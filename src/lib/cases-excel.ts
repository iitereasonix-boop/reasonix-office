// Builds the cases spreadsheet (one row per case) as a real .xlsx, right to left, for Excel and Google Sheets.
import JSZip from "jszip";
import { withDatabaseAccess, type SafeUser } from "@/lib/auth";

const TYPES: Record<string, string> = { OTHER: "غير محدد", CRIMINAL: "جزائي", CIVIL: "مدني", COMMERCIAL: "تجاري", PERSONAL_STATUS: "أحوال شخصية", ADMINISTRATIVE: "إداري" };
const COURTS: Record<string, string> = { OTHER: "", FIRST_INSTANCE: "بداية", MAGISTRATES: "صلح", APPEAL: "استئناف", CASSATION: "تمييز" };
const STATUSES: Record<string, string> = { OPEN: "جديدة", IN_PROGRESS: "نشطة", ON_HOLD: "معلقة", CLOSED: "مغلقة" };

export const CASE_COLUMNS = [
  { title: "اسم القضية", width: 30 },
  { title: "رقم القضية", width: 16 },
  { title: "الموكل", width: 24 },
  { title: "الخصم", width: 26 },
  { title: "نوع القضية", width: 14 },
  { title: "موقع المحكمة", width: 28 },
  { title: "موعد الجلسة القادمة", width: 20 },
  { title: "القاضي", width: 20 },
  { title: "آخر تحديث", width: 46 },
  { title: "الحالة", width: 11 },
] as const;

export type CaseExportFilter = { clientId?: string; status?: string; query?: string; includeClientsWithoutCases?: boolean };

const amman = (value: Date, withTime: boolean) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Amman", year: "numeric", month: "2-digit", day: "2-digit",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}/${part("month")}/${part("day")}${withTime ? ` ${part("hour")}:${part("minute")}` : ""}`;
};

/** Reads the cases the user may see and turns each into one spreadsheet row. */
export async function caseRows(user: SafeUser, filter: CaseExportFilter = {}): Promise<string[][]> {
  const now = new Date();
  const { cases, clients } = await withDatabaseAccess(user, async (tx) => {
    const cases = await tx.legalCase.findMany({
      where: {
        deletedAt: null,
        ...(filter.clientId ? { clientId: filter.clientId } : {}),
        ...(filter.status && filter.status in STATUSES ? { status: filter.status as never } : {}),
      },
      select: {
        title: true, caseNumber: true, type: true, court: true, courtCity: true, mojCourt: true, opposingParties: true, status: true, updatedAt: true,
        client: { select: { id: true, name: true } },
        hearings: { where: { deletedAt: null }, orderBy: { startsAt: "desc" }, select: { startsAt: true, nextStartsAt: true, judge: true, courtroom: true, decision: true } },
        updates: { orderBy: { occurredAt: "desc" }, take: 1, select: { occurredAt: true, note: true, nextHearingAt: true } },
      },
      orderBy: [{ client: { name: "asc" } }, { updatedAt: "desc" }],
    });
    const clients = filter.includeClientsWithoutCases
      ? await tx.client.findMany({
        where: { deletedAt: null, ...(filter.clientId ? { id: filter.clientId } : {}), cases: { none: { deletedAt: null } } },
        select: { name: true }, orderBy: { name: "asc" },
      })
      : [];
    return { cases, clients };
  });

  const words = (filter.query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = cases.map((legalCase) => {
    const upcoming = legalCase.hearings.filter((hearing) => hearing.startsAt >= now).at(-1);
    const latest = legalCase.hearings.find((hearing) => hearing.startsAt < now);
    const update = legalCase.updates[0];
    const nextFromRecords = [latest?.nextStartsAt, update?.nextHearingAt].filter((date): date is Date => !!date && date >= now).sort((a, b) => a.getTime() - b.getTime())[0];
    const next = upcoming?.startsAt ?? nextFromRecords;
    const judge = upcoming?.judge || legalCase.hearings.find((hearing) => hearing.judge)?.judge || "";
    const court = [COURTS[legalCase.court], legalCase.mojCourt].filter(Boolean).join(" - ");
    const location = [court, legalCase.courtCity, upcoming?.courtroom ? `قاعة ${upcoming.courtroom}` : ""].filter(Boolean).join("، ");
    const lastUpdate = update && (!latest?.decision || update.occurredAt >= latest.startsAt)
      ? `${amman(update.occurredAt, false)}: ${update.note}`
      : latest?.decision ? `${amman(latest.startsAt, false)}: ${latest.decision}` : `آخر تعديل على الملف ${amman(legalCase.updatedAt, false)}`;
    return [
      legalCase.title, legalCase.caseNumber, legalCase.client.name, legalCase.opposingParties.join("، "), TYPES[legalCase.type] ?? "",
      location, next ? amman(next, true) : "لا يوجد موعد", judge, lastUpdate, STATUSES[legalCase.status] ?? "",
    ];
  });
  for (const client of clients) rows.push(["لا توجد قضية", "", client.name, "", "", "", "", "", "", ""]);
  return words.length ? rows.filter((row) => words.every((word) => row.join(" ").toLowerCase().includes(word))) : rows;
}

const xml = (text: string) => text.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
const columnName = (index: number) => {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
};

/** One sheet, header row styled and frozen, filters on, text wrapped, sheet direction right to left. */
export async function buildWorkbook(title: string, columns: readonly { title: string; width: number }[], rows: string[][]) {
  const last = columnName(columns.length - 1);
  const cell = (value: string, row: number, column: number, style: number) =>
    `<c r="${columnName(column)}${row}" t="inlineStr" s="${style}"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  const sheetRows = [
    `<row r="1" ht="24" customHeight="1">${columns.map((column, index) => cell(column.title, 1, index, 1)).join("")}</row>`,
    ...rows.map((values, rowIndex) => `<row r="${rowIndex + 2}">${values.map((value, index) => cell(value, rowIndex + 2, index, 2)).join("")}</row>`),
  ].join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="18"/>
<cols>${columns.map((column, index) => `<col min="${index + 1}" max="${index + 1}" width="${column.width}" customWidth="1"/>`).join("")}</cols>
<sheetData>${sheetRows}</sheetData>
<autoFilter ref="A1:${last}${Math.max(rows.length + 1, 1)}"/>
<pageSetup orientation="landscape" paperSize="9"/>
</worksheet>`;
  const sheetName = xml(title.replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet1");
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${sheetName.replace(/'/g, "''")}'!$A$1:$${last}$${Math.max(rows.length + 1, 1)}</definedName></definedNames></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`);
  zip.file("xl/worksheets/sheet1.xml", sheet);
  zip.file("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF4C1D95"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD4D4D8"/></left><right style="thin"><color rgb="FFD4D4D8"/></right><top style="thin"><color rgb="FFD4D4D8"/></top><bottom style="thin"><color rgb="FFD4D4D8"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1" readingOrder="2"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top" wrapText="1" readingOrder="2"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

export const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export function excelFileName(prefix: string, date = new Date()) {
  return `${prefix} - ${amman(date, false).replaceAll("/", "-")}.xlsx`;
}
