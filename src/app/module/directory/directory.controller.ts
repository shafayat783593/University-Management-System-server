import { format } from "date-fns";
import type { Request, Response } from "express";
import httpStatus from "http-status";
import type z from "zod";
import { AuditLogLite } from "../../lib/audit.js";
import { AppError } from "../../utils/AppError.js";
import { catchAsync } from "../../utils/catchAsync.js";
import { sendResponse } from "../../utils/sendResponse.js";
import { DirectoryExport } from "./directory.export.js";
import { DirectoryService } from "./directory.service.js";
import { DirectoryValidation } from "./directory.validation.js";

const parseQuery = <T extends z.ZodType>(schema: T, query: unknown): z.infer<T> => {
	const result = schema.safeParse(query);
	if (!result.success) {
		const message = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ");
		throw new AppError(httpStatus.BAD_REQUEST, message);
	}
	return result.data;
};

const getSummary = catchAsync(async (_req: Request, res: Response) => {
	const data = await DirectoryService.getSummary();
	sendResponse(res, { success: true, statusCode: httpStatus.OK, message: "Directory summary retrieved", data });
});

const listUsers = catchAsync(async (req: Request, res: Response) => {
	const query = parseQuery(DirectoryValidation.list, req.query);
	const { data, meta } = await DirectoryService.listUsers(query);
	sendResponse(res, { success: true, statusCode: httpStatus.OK, message: "People retrieved", data, meta });
});

const getUserDetail = catchAsync(async (req: Request, res: Response) => {
	const data = await DirectoryService.getUserDetail(req.params.id as string);
	sendResponse(res, { success: true, statusCode: httpStatus.OK, message: "Profile retrieved", data });
});

const exportUsers = catchAsync(async (req: Request, res: Response) => {
	const { format: type, ...filters } = parseQuery(DirectoryValidation.exportFile, req.query);
	const rows = await DirectoryService.exportRows(filters);

	const kind = filters.admission || filters.session ? "STUDENT" : filters.verification ? "INSTRUCTOR" : filters.role;
	const layout = kind === "STUDENT" || kind === "INSTRUCTOR" ? kind : "ALL";
	const title = { STUDENT: "Student list", INSTRUCTOR: "Instructor list", ALL: "People list" }[layout];
	const applied = Object.entries(filters)
		.filter(([key, value]) => value !== undefined && key !== "role" && !key.endsWith("Id"))
		.map(([key, value]) => `${key}: ${value}`);
	if (filters.departmentId) applied.push(`department: ${rows[0]?.department?.name ?? "selected"}`);
	if (filters.semesterId) applied.push("one semester only");
	const subtitle = [
		"Northfield University",
		`${rows.length} records`,
		`generated ${format(new Date(), "dd MMM yyyy")}`,
		...applied,
	].join("  |  ");

	const input = { kind: layout, title, subtitle, rows } as const;
	const buffer = type === "pdf" ? await DirectoryExport.toPdf(input) : await DirectoryExport.toDocx(input);

	// A bulk export of personal data should leave a trace.
	await AuditLogLite.write(req.user!.userId, "DIRECTORY_EXPORTED", "User", "bulk", null, {
		...filters,
		format: type,
		records: rows.length,
	});

	res.setHeader(
		"Content-Type",
		type === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	);
	res.setHeader("Content-Disposition", `attachment; filename="${layout.toLowerCase()}-list.${type}"`);
	res.send(buffer);
});

export const DirectoryController = { getSummary, listUsers, getUserDetail, exportUsers };
