import { HttpError, route, staffRoles } from "@/lib/api";
import { logAudit } from "@/lib/auth";
import { buildWorkbook, CASE_COLUMNS, caseRows, excelFileName, XLSX_MIME } from "@/lib/cases-excel";
import { office } from "@/lib/office";

/** Downloads the cases the user may see as an Excel sheet. ?scope=clients also lists clients without a case. */
export const GET = route(staffRoles, async (user, request) => {
  const params = request.nextUrl.searchParams;
  const clientId = params.get("clientId") || undefined;
  const status = params.get("status") || undefined;
  const query = params.get("q")?.slice(0, 120) || undefined;
  const scope = params.get("scope") === "clients" ? "clients" : "cases";
  const rows = await caseRows(user, { clientId, status, query, includeClientsWithoutCases: scope === "clients" });
  if (clientId && !rows.length) throw new HttpError("العميل غير موجود أو لا توجد له بيانات.", 404);
  const file = await buildWorkbook(scope === "clients" ? "العملاء والقضايا" : "القضايا", CASE_COLUMNS, rows);
  await logAudit(user, "CASES_EXPORTED", "LegalCase", "export", { rows: rows.length, scope });
  const name = excelFileName(`${scope === "clients" ? "العملاء والقضايا" : "القضايا"} - ${office.shortName}`);
  return new Response(new Uint8Array(file), {
    headers: {
      "Content-Type": XLSX_MIME,
      "Content-Disposition": `attachment; filename="cases.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "no-store",
    },
  });
});
