import httpStatus from "http-status";
import { EnrollmentStatus, Role } from "../../../generated/prisma/enums.js";
import type { StudentProfileWhereInput, UserWhereInput } from "../../../generated/prisma/models.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../utils/AppError.js";
import type { IDirectoryFilters } from "./directory.validation.js";

const EXPORT_LIMIT = 5000;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

/** There is no session column: a student's session is the year admission was confirmed (Dhaka time). */
const sessionOf = (confirmedAt: Date) => new Date(confirmedAt.getTime() + DHAKA_OFFSET_MS).getUTCFullYear();
const sessionRange = (year: number) => ({
	gte: new Date(Date.UTC(year, 0, 1) - DHAKA_OFFSET_MS),
	lt: new Date(Date.UTC(year + 1, 0, 1) - DHAKA_OFFSET_MS),
});

const admissionWhere = (admission: NonNullable<IDirectoryFilters["admission"]>): UserWhereInput => {
	const unadmitted = (rest: StudentProfileWhereInput): UserWhereInput => ({
		studentProfile: { is: { admissionConfirmedAt: null, ...rest } },
	});
	switch (admission) {
		case "ADMITTED":
			return { studentProfile: { is: { admissionConfirmedAt: { not: null } } } };
		case "NOT_ADMITTED":
			return { OR: [{ studentProfile: { is: null } }, unadmitted({})] };
		case "PAYMENT_PENDING":
			return unadmitted({ admissionApplication: { is: { status: "APPROVED" } } });
		case "UNDER_REVIEW":
			return unadmitted({ admissionApplication: { is: { status: "SUBMITTED" } } });
		case "REJECTED":
			return unadmitted({ admissionApplication: { is: { status: "REJECTED" } } });
		case "ACCOUNT_ONLY":
			return { OR: [{ studentProfile: { is: null } }, unadmitted({ admissionApplication: { is: null } })] };
	}
};

const buildWhere = (f: IDirectoryFilters): UserWhereInput => {
	const and: UserWhereInput[] = [{ isDeleted: false }];

	// Student-only filters imply the student role; instructor-only ones likewise.
	const role = f.admission || f.session ? Role.STUDENT : f.verification ? Role.INSTRUCTOR : f.role;
	if (role) and.push({ role });

	if (f.departmentId) {
		and.push({
			OR: [
				{ role: Role.STUDENT, studentProfile: { is: { departmentId: f.departmentId } } },
				{ role: Role.INSTRUCTOR, instructorProfile: { is: { departmentId: f.departmentId } } },
			],
		});
	}
	if (f.admission) and.push(admissionWhere(f.admission));
	if (f.session) {
		and.push({ studentProfile: { is: { admissionConfirmedAt: sessionRange(f.session) } } });
	}
	if (f.verification) and.push({ instructorProfile: { is: { verificationStatus: f.verification } } });
	if (f.semesterId) {
		const inTerm = { semesterId: f.semesterId };
		and.push({
			OR: [
				{
					role: Role.STUDENT,
					studentProfile: {
						is: { enrollments: { some: { status: EnrollmentStatus.ENROLLED, section: inTerm } } },
					},
				},
				{
					role: Role.INSTRUCTOR,
					instructorProfile: {
						is: { OR: [{ sections: { some: inTerm } }, { coTeachingSections: { some: { section: inTerm } } }] },
					},
				},
			],
		});
	}
	if (f.searchTerm) {
		const contains = { contains: f.searchTerm, mode: "insensitive" as const };
		and.push({
			OR: [
				{ name: contains },
				{ email: contains },
				{ studentProfile: { is: { OR: [{ studentIdCode: contains }, { phone: contains }] } } },
			],
		});
	}
	return { AND: and };
};

const sectionSelect = {
	semester: { select: { id: true, name: true, year: true, term: true, createdAt: true } },
	course: { select: { code: true, title: true } },
} as const;

// An explicit select: password hashes and storage ids must never leave this module.
const USER_SELECT = {
	id: true,
	name: true,
	email: true,
	role: true,
	status: true,
	emailVerified: true,
	imageUrl: true,
	createdAt: true,
	studentProfile: {
		select: {
			studentIdCode: true,
			admissionConfirmedAt: true,
			phone: true,
			department: { select: { id: true, name: true, code: true } },
			admissionApplication: { select: { status: true } },
			enrollments: {
				where: { status: EnrollmentStatus.ENROLLED },
				select: { section: { select: sectionSelect } },
			},
		},
	},
	instructorProfile: {
		select: {
			qualification: true,
			verificationStatus: true,
			department: { select: { id: true, name: true, code: true } },
			sections: { select: sectionSelect },
			coTeachingSections: { select: { section: { select: sectionSelect } } },
		},
	},
} as const;

const findRows = (where: UserWhereInput, skip: number, take: number) =>
	prisma.user.findMany({
		where,
		select: USER_SELECT,
		orderBy: [{ role: "asc" }, { name: "asc" }, { id: "asc" }],
		skip,
		take,
	});

type UserRecord = Awaited<ReturnType<typeof findRows>>[number];

const admissionStatus = (s: UserRecord["studentProfile"]) => {
	if (s?.admissionConfirmedAt) return "ADMITTED";
	const application = s?.admissionApplication?.status;
	if (application === "APPROVED") return "PAYMENT_PENDING";
	if (application === "SUBMITTED") return "UNDER_REVIEW";
	if (application === "REJECTED") return "REJECTED";
	return "ACCOUNT_ONLY";
};

const toRow = (u: UserRecord, semesterId?: string) => {
	const student = u.role === Role.STUDENT ? u.studentProfile : null;
	const instructor = u.role === Role.INSTRUCTOR ? u.instructorProfile : null;

	// Semester number = how many different terms the student has enrolled in so far.
	const terms = [
		...new Map((student?.enrollments ?? []).map((e) => [e.section.semester.id, e.section.semester])).values(),
	].sort((a, b) => a.year - b.year || a.createdAt.getTime() - b.createdAt.getTime());
	const selected = semesterId ? terms.findIndex((t) => t.id === semesterId) : terms.length - 1;
	const term = terms[selected];

	const taught = instructor
		? [...instructor.sections, ...instructor.coTeachingSections.map((c) => c.section)].filter(
				(s) => !semesterId || s.semester.id === semesterId,
			)
		: [];

	return {
		id: u.id,
		name: u.name,
		email: u.email,
		role: u.role,
		accountStatus: u.status,
		emailVerified: u.emailVerified,
		imageUrl: u.imageUrl,
		joinedAt: u.createdAt,
		department: (student ?? instructor)?.department ?? null,
		phone: student?.phone ?? null,
		studentIdCode: student?.studentIdCode ?? null,
		admission: u.role === Role.STUDENT ? admissionStatus(u.studentProfile) : null,
		session: student?.admissionConfirmedAt ? sessionOf(student.admissionConfirmedAt) : null,
		semester: term ? { number: selected + 1, name: term.name } : null,
		qualification: instructor?.qualification ?? null,
		verification: instructor?.verificationStatus ?? null,
		courses: [...new Set(taught.map((s) => `${s.course.code} (${s.semester.name})`))],
	};
};

export type IDirectoryRow = ReturnType<typeof toRow>;

const listUsers = async (query: IDirectoryFilters & { page: number; limit: number }) => {
	const { page, limit, ...filters } = query;
	const where = buildWhere(filters);
	const [rows, total] = await Promise.all([
		findRows(where, (page - 1) * limit, limit),
		prisma.user.count({ where }),
	]);
	return {
		data: rows.map((u) => toRow(u, filters.semesterId)),
		meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
	};
};

const exportRows = async (filters: IDirectoryFilters) => {
	const where = buildWhere(filters);
	const total = await prisma.user.count({ where });
	if (total > EXPORT_LIMIT) {
		throw new AppError(httpStatus.BAD_REQUEST, `${total} people match. Narrow the filters to ${EXPORT_LIMIT} or fewer.`);
	}
	const rows = await findRows(where, 0, EXPORT_LIMIT);
	return rows.map((u) => toRow(u, filters.semesterId));
};

const getSummary = async () => {
	const live = { isDeleted: false } as const;
	const students: UserWhereInput = { ...live, role: Role.STUDENT };
	const count = (where: UserWhereInput) => prisma.user.count({ where });
	const studentsWith = (a: NonNullable<IDirectoryFilters["admission"]>) =>
		count({ AND: [students, admissionWhere(a)] });

	const [total, admitted, paymentPending, underReview, rejected, accountOnly, instructors, pending, admins] =
		await Promise.all([
			count(students),
			studentsWith("ADMITTED"),
			studentsWith("PAYMENT_PENDING"),
			studentsWith("UNDER_REVIEW"),
			studentsWith("REJECTED"),
			studentsWith("ACCOUNT_ONLY"),
			count({ ...live, role: Role.INSTRUCTOR, instructorProfile: { is: { verificationStatus: "APPROVED" } } }),
			count({ ...live, role: Role.INSTRUCTOR, instructorProfile: { is: { verificationStatus: "PENDING" } } }),
			count({ ...live, role: Role.ADMIN }),
		]);

	const [departments, semesters, confirmed] = await Promise.all([
		prisma.department.findMany({ select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
		prisma.semester.findMany({
			select: { id: true, name: true, status: true },
			orderBy: [{ year: "desc" }, { createdAt: "desc" }],
		}),
		prisma.studentProfile.findMany({
			where: { admissionConfirmedAt: { not: null }, user: live },
			select: { admissionConfirmedAt: true },
		}),
	]);

	const byDepartment = await Promise.all(
		departments.map(async (d) => {
			const inDept: UserWhereInput = { ...students, studentProfile: { is: { departmentId: d.id } } };
			const [all, admittedCount, teachers] = await Promise.all([
				count(inDept),
				count({
					...students,
					studentProfile: { is: { departmentId: d.id, admissionConfirmedAt: { not: null } } },
				}),
				count({
					...live,
					role: Role.INSTRUCTOR,
					instructorProfile: { is: { departmentId: d.id, verificationStatus: "APPROVED" } },
				}),
			]);
			return { ...d, students: all, admitted: admittedCount, instructors: teachers };
		}),
	);

	const bySemester = await Promise.all(
		semesters.map(async (s) => ({
			...s,
			students: await count({ AND: [students, buildWhere({ semesterId: s.id })] }),
		})),
	);

	const sessions = new Map<number, number>();
	for (const c of confirmed) {
		const year = sessionOf(c.admissionConfirmedAt as Date);
		sessions.set(year, (sessions.get(year) ?? 0) + 1);
	}

	return {
		students: {
			total,
			admitted,
			notAdmitted: total - admitted,
			paymentPending,
			underReview,
			rejected,
			accountOnly,
		},
		instructors: { approved: instructors, pending },
		admins,
		byDepartment,
		bySemester,
		bySession: [...sessions].map(([year, n]) => ({ year, students: n })).sort((a, b) => b.year - a.year),
	};
};

/** Everything an admin may read about one person. */
const getUserDetail = async (userId: string) => {
	const user = await prisma.user.findFirst({ where: { id: userId, isDeleted: false }, select: USER_SELECT });
	if (!user) throw new AppError(httpStatus.NOT_FOUND, "User not found");

	const [student, instructor] = await Promise.all([
		prisma.studentProfile.findUnique({
			where: { userId },
			select: {
				address: true,
				dateOfBirth: true,
				guardianName: true,
				guardianPhone: true,
				bloodGroup: true,
				admissionApplication: {
					select: {
						previousInstitution: true,
						sscBoard: true,
						sscYear: true,
						sscGpa: true,
						hscBoard: true,
						hscYear: true,
						hscGpa: true,
						presentAddress: true,
						permanentAddress: true,
					},
				},
				invoices: { select: { payableAmount: true, paidAmount: true, status: true } },
			},
		}),
		prisma.instructorProfile.findUnique({ where: { userId }, select: { resumeUrl: true } }),
	]);

	const invoices = (student?.invoices ?? []).filter((i) => i.status !== "CANCELLED");
	const sum = (key: "payableAmount" | "paidAmount") => invoices.reduce((a, i) => a + Number(i[key]), 0);

	return {
		...toRow(user),
		personal: student
			? {
					address: student.address,
					dateOfBirth: student.dateOfBirth,
					guardianName: student.guardianName,
					guardianPhone: student.guardianPhone,
					bloodGroup: student.bloodGroup,
				}
			: null,
		application: student?.admissionApplication ?? null,
		fees: user.role === Role.STUDENT ? { billed: sum("payableAmount"), paid: sum("paidAmount") } : null,
		enrolledCourses: (user.studentProfile?.enrollments ?? []).map(
			(e) => `${e.section.course.code} ${e.section.course.title} (${e.section.semester.name})`,
		),
		resumeUrl: instructor?.resumeUrl ?? null,
	};
};

export const DirectoryService = { getSummary, listUsers, exportRows, getUserDetail };
