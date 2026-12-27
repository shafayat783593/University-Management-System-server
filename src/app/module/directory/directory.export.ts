import { format } from "date-fns";
import {
	AlignmentType,
	Document,
	Packer,
	PageOrientation,
	Paragraph,
	Table,
	TableCell,
	TableRow,
	TextRun,
	WidthType,
} from "docx";
import PDFDocument from "pdfkit";
import type { IDirectoryRow } from "./directory.service.js";

interface IColumn {
	header: string;
	/** share of the table width */
	width: number;
	value: (r: IDirectoryRow) => string;
}

const label = (v: string | null) =>
	v ? v.charAt(0) + v.slice(1).toLowerCase().replaceAll("_", " ") : "-";

const name: IColumn = { header: "Name", width: 16, value: (r) => r.name };
const email: IColumn = { header: "Email", width: 22, value: (r) => r.email };
const department: IColumn = { header: "Dept", width: 7, value: (r) => r.department?.code ?? "-" };

const COLUMNS: Record<"STUDENT" | "INSTRUCTOR" | "ALL", IColumn[]> = {
	STUDENT: [
		name,
		email,
		{ header: "Phone", width: 12, value: (r) => r.phone ?? "-" },
		{ header: "Student ID", width: 12, value: (r) => r.studentIdCode ?? "-" },
		department,
		{ header: "Admission", width: 11, value: (r) => label(r.admission) },
		{ header: "Session", width: 7, value: (r) => String(r.session ?? "-") },
		{
			header: "Semester",
			width: 13,
			value: (r) => (r.semester ? `${r.semester.number} (${r.semester.name})` : "-"),
		},
	],
	INSTRUCTOR: [
		name,
		email,
		department,
		{ header: "Qualification", width: 18, value: (r) => r.qualification ?? "-" },
		{ header: "Status", width: 10, value: (r) => label(r.verification) },
		{ header: "Courses", width: 27, value: (r) => r.courses.join(", ") || "-" },
	],
	ALL: [
		name,
		email,
		{ header: "Role", width: 10, value: (r) => label(r.role) },
		department,
		{ header: "Account", width: 9, value: (r) => label(r.accountStatus) },
		{ header: "Joined", width: 10, value: (r) => format(r.joinedAt, "dd MMM yyyy") },
	],
};

export interface IExportInput {
	kind: keyof typeof COLUMNS;
	title: string;
	subtitle: string;
	rows: IDirectoryRow[];
}

const table = ({ kind, rows }: IExportInput) => {
	const columns: IColumn[] = [{ header: "#", width: 4, value: () => "" }, ...COLUMNS[kind]];
	const total = columns.reduce((a, c) => a + c.width, 0);
	const body = rows.map((r, i) => columns.map((c, j) => (j === 0 ? String(i + 1) : c.value(r))));
	return { columns, shares: columns.map((c) => c.width / total), body };
};

/** Note: the built-in PDF fonts are Latin only; use the Word export for Bangla text. */
const toPdf = (input: IExportInput): Promise<Buffer> => {
	const { columns, shares, body } = table(input);
	const margin = 32;
	const doc = new PDFDocument({ size: "A4", layout: "landscape", margin, bufferPages: true });
	const chunks: Buffer[] = [];
	const done = new Promise<Buffer>((resolve, reject) => {
		doc.on("data", (c: Buffer) => chunks.push(c));
		doc.on("end", () => resolve(Buffer.concat(chunks)));
		doc.on("error", reject);
	});

	const width = doc.page.width - margin * 2;
	const widths = shares.map((s) => s * width);
	const bottom = () => doc.page.height - margin - 16;

	const drawRow = (cells: string[], y: number, header: boolean) => {
		doc.font(header ? "Helvetica-Bold" : "Helvetica").fontSize(8);
		const height = Math.max(...cells.map((c, i) => doc.heightOfString(c, { width: widths[i] - 6 }))) + 8;
		if (header) doc.rect(margin, y, width, height).fill("#efeaf6");
		doc.fillColor("black");
		let x = margin;
		cells.forEach((c, i) => {
			doc.text(c, x + 3, y + 4, { width: widths[i] - 6 });
			x += widths[i];
		});
		doc.moveTo(margin, y + height).lineTo(margin + width, y + height).lineWidth(0.5).stroke("#cccccc");
		return y + height;
	};
	const rowHeight = (cells: string[]) => {
		doc.font("Helvetica").fontSize(8);
		return Math.max(...cells.map((c, i) => doc.heightOfString(c, { width: widths[i] - 6 }))) + 8;
	};

	doc.font("Helvetica-Bold").fontSize(15).fillColor("black").text(input.title);
	doc.font("Helvetica").fontSize(9).fillColor("gray").text(input.subtitle);
	const headers = columns.map((c) => c.header);
	let y = drawRow(headers, doc.y + 10, true);
	for (const cells of body) {
		if (y + rowHeight(cells) > bottom()) {
			doc.addPage();
			y = drawRow(headers, margin, true);
		}
		y = drawRow(cells, y, false);
	}

	const pages = doc.bufferedPageRange().count;
	for (let i = 0; i < pages; i++) {
		doc.switchToPage(i);
		// writing below the margin would otherwise add a blank page
		doc.page.margins.bottom = 0;
		doc.font("Helvetica").fontSize(8).fillColor("gray");
		doc.text(`Page ${i + 1} of ${pages}`, margin, doc.page.height - 26, { width, align: "right" });
	}
	doc.end();
	return done;
};

const toDocx = (input: IExportInput): Promise<Buffer> => {
	const { columns, shares, body } = table(input);
	// A4 landscape with 0.5in margins, in twentieths of a point
	const tableWidth = 16838 - 720 * 2;
	const widths = shares.map((s) => Math.floor(s * tableWidth));
	const row = (cells: string[], header = false) =>
		new TableRow({
			tableHeader: header,
			children: cells.map(
				(text, i) =>
					new TableCell({
						width: { size: widths[i], type: WidthType.DXA },
						shading: header ? { fill: "EFEAF6" } : undefined,
						margins: { top: 60, bottom: 60, left: 80, right: 80 },
						children: [new Paragraph({ children: [new TextRun({ text, bold: header, size: 16 })] })],
					}),
			),
		});

	const doc = new Document({
		sections: [
			{
				properties: {
					page: {
						// docx swaps width/height itself for landscape
						size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE },
						margin: { top: 720, bottom: 720, left: 720, right: 720 },
					},
				},
				children: [
					new Paragraph({ children: [new TextRun({ text: input.title, bold: true, size: 30 })] }),
					new Paragraph({
						alignment: AlignmentType.LEFT,
						spacing: { after: 200 },
						children: [new TextRun({ text: input.subtitle, color: "666666", size: 18 })],
					}),
					new Table({
						width: { size: tableWidth, type: WidthType.DXA },
						columnWidths: widths,
						rows: [row(columns.map((c) => c.header), true), ...body.map((cells) => row(cells))],
					}),
				],
			},
		],
	});
	return Packer.toBuffer(doc);
};

export const DirectoryExport = { toPdf, toDocx };
