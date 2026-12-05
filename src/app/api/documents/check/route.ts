import { HttpError, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { compareScan, preFilingCheck } from "@/lib/workflows";

/**
 * Two document checks that read the stored text, so nothing is sent anywhere:
 * ?mode=compare&a=<original>&b=<signed scan>  — what changed between the original and the scan;
 * ?mode=filing&main=<pleading>&attachments=<id,id> — problems to fix before filing.
 */
export const GET = route(staffRoles, async (user, request) => {
  const params = request.nextUrl.searchParams;
  const mode = params.get("mode");
  const ids = mode === "compare" ? [params.get("a"), params.get("b")] : [params.get("main"), ...(params.get("attachments") ?? "").split(",")];
  const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if ((mode === "compare" && wanted.length !== 2) || (mode === "filing" && !params.get("main"))) throw new HttpError("اختر المستندات المطلوب فحصها.");
  if (mode !== "compare" && mode !== "filing") throw new HttpError("نوع الفحص غير معروف.");
  if (wanted.length > 40) throw new HttpError("اختر 40 مستنداً على الأكثر.");
  const documents = await withDatabaseAccess(user, (tx) =>
    tx.document.findMany({
      where: { id: { in: wanted }, deletedAt: null },
      select: { id: true, title: true, caseId: true, pageCount: true, pages: { orderBy: { page: "asc" }, select: { page: true, text: true } } },
    }),
  );
  if (documents.length !== wanted.length) throw new HttpError("أحد المستندات غير موجود أو غير متاح لك.", 404);
  const byId = new Map(documents.map((document) => [document.id, document]));
  const caseId = documents[0].caseId;
  if (mode === "compare") {
    const [original, scan] = [byId.get(params.get("a") as string)!, byId.get(params.get("b") as string)!];
    if (!scan.pages.length) throw new HttpError("لا يوجد نص مقروء في النسخة الممسوحة. فعّل القراءة بالذكاء الاصطناعي أو أدخل النص يدوياً من عارض المستند.", 409);
    const differences = compareScan(original.pages, scan.pages);
    await logAudit(user, "DOCUMENTS_COMPARED", "Document", scan.id, { original: original.id, differences: differences.length }, caseId);
    return { original: { id: original.id, title: original.title }, scan: { id: scan.id, title: scan.title }, differences };
  }
  const main = byId.get(params.get("main") as string)!;
  const attachments = wanted.filter((id) => id !== main.id).map((id) => byId.get(id)!);
  const notes = preFilingCheck(main, attachments);
  await logAudit(user, "PRE_FILING_CHECK", "Document", main.id, { attachments: attachments.length, notes: notes.length }, caseId);
  return {
    main: { id: main.id, title: main.title },
    attachments: attachments.map((doc) => ({ id: doc.id, title: doc.title, pages: doc.pageCount })),
    notes,
  };
});
