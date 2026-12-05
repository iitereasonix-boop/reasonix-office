import JSZip from "jszip";
import { Role } from "@prisma/client";
import { HttpError, route } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { displayDate, displayDateTime } from "@/lib/dates";
import { office } from "@/lib/office";

const escape = (value: unknown) => String(value ?? "").replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[char] as string);
const safeName = (value: string) => value.replace(/[\\/:*?"<>|]+/g, "-").slice(0, 120);
const CATEGORY: Record<string, string> = { PLEADING: "لوائح ومذكرات", EVIDENCE: "بينات", COURT_ORDER: "قرارات المحكمة", CONTRACT: "عقود", POWER_OF_ATTORNEY: "وكالات", CORRESPONDENCE: "مراسلات", OTHER: "أخرى" };

/**
 * The final copy of the file for the client: every current document in a folder by kind, and a summary
 * page of hearings, judgments, filings, updates and originals. Private notes, fees and drafts stay out.
 */
export const GET = route([Role.SENIOR_LAWYER], async (user, request) => {
  const caseId = request.nextUrl.searchParams.get("caseId");
  if (!caseId) throw new HttpError("اختر القضية.");
  const file = await withDatabaseAccess(user, (tx) =>
    tx.legalCase.findFirst({
      where: { id: caseId, deletedAt: null },
      select: {
        caseNumber: true, title: true, summary: true, mojNumber: true, mojYear: true, courtCity: true, opposingParties: true,
        client: { select: { name: true } },
        hearings: { where: { deletedAt: null }, orderBy: { startsAt: "asc" }, select: { startsAt: true, purpose: true, decision: true } },
        judgments: { where: { deletedAt: null }, orderBy: { decidedAt: "asc" }, select: { title: true, decidedAt: true, summary: true } },
        updates: { orderBy: { occurredAt: "asc" }, select: { occurredAt: true, note: true } },
        filings: { where: { deletedAt: null }, orderBy: { createdAt: "asc" }, select: { title: true, status: true, filedAt: true, incomingNumber: true } },
        originals: { where: { deletedAt: null }, select: { title: true, status: true, holder: true } },
        documents: { where: { deletedAt: null, redactedFromId: null }, orderBy: { createdAt: "asc" }, select: { id: true, title: true, fileName: true, category: true, version: true, rootId: true, content: true } },
      },
    }),
  );
  if (!file) throw new HttpError("القضية غير موجودة.", 404);
  // Only the latest version of each document goes to the client.
  const latest = new Map<string, (typeof file.documents)[number]>();
  for (const document of file.documents) {
    const root = document.rootId ?? document.id;
    const current = latest.get(root);
    if (!current || document.version > current.version) latest.set(root, document);
  }
  const zip = new JSZip();
  const used = new Set<string>();
  for (const document of latest.values()) {
    const folder = CATEGORY[document.category] ?? "أخرى";
    const extension = document.fileName.includes(".") ? document.fileName.slice(document.fileName.lastIndexOf(".")) : "";
    let name = `${folder}/${safeName(document.title)}${extension}`;
    for (let n = 2; used.has(name); n += 1) name = `${folder}/${safeName(document.title)} (${n})${extension}`;
    used.add(name);
    zip.file(name, document.content);
  }
  const rows = (items: string[][]) => items.length ? `<table>${items.map((cells) => `<tr>${cells.map((cell) => `<td>${escape(cell)}</td>`).join("")}</tr>`).join("")}</table>` : "<p>لا يوجد.</p>";
  const summary = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>ملخص القضية ${escape(file.caseNumber)}</title>
<style>body{font-family:Arial,sans-serif;max-width:880px;margin:24px auto;line-height:1.8;color:#111}h1{font-size:22px}h2{font-size:17px;border-bottom:1px solid #999;margin-top:28px}table{width:100%;border-collapse:collapse}td{border:1px solid #ccc;padding:6px;vertical-align:top}</style></head><body>
<h1>${escape(office.name)}<br>ملخص القضية ${escape(file.caseNumber)}</h1>
<p><b>الموكل:</b> ${escape(file.client.name)}<br><b>الموضوع:</b> ${escape(file.title)}${file.mojNumber ? `<br><b>رقم الدعوى في الوزارة:</b> ${escape(file.mojNumber)}/${escape(file.mojYear)}` : ""}${file.opposingParties.length ? `<br><b>الخصوم:</b> ${escape(file.opposingParties.join("، "))}` : ""}</p>
${file.summary ? `<p>${escape(file.summary)}</p>` : ""}
<h2>الجلسات</h2>${rows(file.hearings.map((item) => [displayDateTime(item.startsAt), item.purpose ?? "", item.decision ?? ""]))}
<h2>الأحكام</h2>${rows(file.judgments.map((item) => [displayDate(item.decidedAt), item.title, item.summary]))}
<h2>اللوائح والطلبات المقدمة</h2>${rows(file.filings.map((item) => [item.title, item.status === "FILED" ? `أودعت ${item.filedAt ? displayDate(item.filedAt) : ""} — وارد ${item.incomingNumber ?? ""}` : item.status]))}
<h2>تحديثات القضية</h2>${rows(file.updates.map((item) => [displayDate(item.occurredAt), item.note]))}
<h2>الأصول</h2>${rows(file.originals.map((item) => [item.title, item.status === "RETURNED" ? `سُلّم إلى ${item.holder ?? "الموكل"}` : "لدى المكتب"]))}
<h2>المستندات المرفقة</h2>${rows([...used].sort().map((name) => [name]))}
<p style="margin-top:32px;color:#555">أُعدّ في ${escape(displayDateTime(new Date()))}</p></body></html>`;
  zip.file("ملخص-القضية.html", summary);
  const content = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  await logAudit(user, "FINAL_COPY_EXPORTED", "LegalCase", caseId, { documents: latest.size }, caseId);
  return new Response(new Blob([content as BlobPart]), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`ملف-القضية-${safeName(file.caseNumber)}.zip`)}`,
      "Cache-Control": "private, no-store",
    },
  });
});
