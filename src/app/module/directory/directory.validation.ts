import z from "zod";

// "?departmentId=" from an empty <select> means "no filter".
const optional = <T extends z.ZodType>(schema: T) =>
	z.preprocess((v) => (v === "" ? undefined : v), schema.optional());

const filters = z.object({
	role: optional(z.enum(["STUDENT", "INSTRUCTOR", "ADMIN"])),
	departmentId: optional(z.string()),
	// students only
	admission: optional(
		z.enum(["ADMITTED", "NOT_ADMITTED", "PAYMENT_PENDING", "UNDER_REVIEW", "REJECTED", "ACCOUNT_ONLY"]),
	),
	session: optional(z.coerce.number().int().min(2000).max(2100)),
	// students enrolled in / instructors teaching in this semester
	semesterId: optional(z.string()),
	// instructors only
	verification: optional(z.enum(["PENDING", "APPROVED", "REJECTED"])),
	searchTerm: optional(z.string().trim().max(100)),
});

const list = filters.extend({
	page: z.coerce.number().int().min(1).default(1),
	limit: z.coerce.number().int().min(1).max(100).default(20),
});

const exportFile = filters.extend({ format: z.enum(["pdf", "docx"]) });

export type IDirectoryFilters = z.infer<typeof filters>;

export const DirectoryValidation = { list, exportFile };
