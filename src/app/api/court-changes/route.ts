import { NextResponse } from "next/server";
import { CaseStatus, CourtChangeKind, CourtChangeStatus } from "@prisma/client";
import { z } from "zod";
import { HttpError, officeRoles, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { displayDateTime } from "@/lib/dates";
import { extractPages, MAX_DOCUMENT_BYTES } from "@/lib/documents";
import { staffNames } from "@/lib/office-data";
import { aiAllowed } from "@/lib/settings";
import { normalizeArabic } from "@/lib/text";
import { parseCourtNotice, referenceMatches } from "@/lib/workflows";

const applySchema = z.object({
  caseId: z.string().optional(),
  newStartsAt: z.string().datetime().optional(),
  status: z.nativeEnum(CaseStatus).optional(),
  notifyClient: z.boolean().default(true),
});

export const GET = route(staffRoles, async (user, request) => {
  const status = request.nextUrl.searchParams.get("status") as CourtChangeStatus | null;
  const changes = await withDatabaseAccess(user, (tx) =>
    tx.courtChange.findMany({
      where: { status: status && status in CourtChangeStatus ? status : undefined },
      include: { legalCase: { select: { id: true, caseNumber: true, title: true, client: { select: { name: true } } } } },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
  );
  const names = await staffNames(changes.flatMap((item) => [item.createdById, item.appliedById]));
  return { changes: changes.map((item) => ({ ...item, createdByName: names.get(item.createdById) ?? "—", appliedByName: item.appliedById ? names.get(item.appliedById) ?? "—" : null })) };
});

/**
 * "Upload the court notice and update the case": reads the notice, matches the case by its number,
 * and proposes the change next to the current value. Nothing changes until a lawyer applies it.
 */
export const POST = route(officeRoles, async (user, request) => {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const pasted = String(form?.get("text") ?? "").trim();
  if (!(file instanceof File) && pasted.length < 10) throw new HttpError("ارفع إشعار المحكمة أو الصق نصه.");
  let text = pasted;
  let content: Buffer<ArrayBuffer> | null = null;
  if (file instanceof File) {
    if (file.size === 0 || file.size > MAX_DOCUMENT_BYTES) throw new HttpError("حجم الملف يجب ألا يتجاوز 15 ميغابايت.");
    content = Buffer.from(await file.arrayBuffer());
    const pages = await extractPages(content, file.type || "application/octet-stream", await aiAllowed(user), file.name).catch(() => []);
    text = [pasted, ...pages.map((page) => page.text)].filter(Boolean).join("\n");
    if (!text.trim()) throw new HttpError("لم أتمكن من قراءة نص الإشعار. فعّل القراءة بالذكاء الاصطناعي للملفات الممسوحة، أو الصق النص.", 409);
  }
  const notice = parseCourtNotice(text);
  const change = await withDatabaseAccess(user, async (tx) => {
    const cases = await tx.legalCase.findMany({ where: { deletedAt: null }, select: { id: true, caseNumber: true, mojNumber: true, mojYear: true } });
    const reference = notice.references.find((ref) => cases.some((item) => referenceMatches(ref, item))) ?? notice.references[0] ?? null;
    const legalCase = reference ? cases.find((item) => referenceMatches(reference, item)) ?? null : null;
    const now = new Date();
    const upcoming = legalCase ? await tx.hearing.findFirst({ where: { caseId: legalCase.id, deletedAt: null, startsAt: { gte: new Date(now.getTime() - 86_400_000) } }, orderBy: { startsAt: "asc" } }) : null;
    const proposed = notice.dates.map((item) => new Date(item.iso)).filter((date) => date >= new Date(now.getTime() - 86_400_000) && (!upcoming || date.getTime() !== upcoming.startsAt.getTime())).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
    const kind = proposed ? (upcoming ? CourtChangeKind.HEARING_DATE : CourtChangeKind.NEW_HEARING) : CourtChangeKind.STATUS;
    let sourceDocumentId: string | null = null;
    if (legalCase && file instanceof File && content) {
      const saved = await tx.document.create({
        data: {
          caseId: legalCase.id, title: `إشعار محكمة — ${file.name}`.slice(0, 200), fileName: file.name, mimeType: file.type || "application/octet-stream", size: file.size, content,
          category: "COURT_ORDER", pageCount: 1, extraction: "READY", uploadedById: user.id,
          pages: { create: { page: 1, text: text.slice(0, 50_000), searchText: normalizeArabic(text.slice(0, 50_000)) } },
        },
        select: { id: true },
      });
      sourceDocumentId = saved.id;
    }
    return tx.courtChange.create({
      data: {
        caseId: legalCase?.id, kind, caseReference: reference, hearingId: upcoming?.id, oldValue: upcoming ? upcoming.startsAt.toISOString() : null,
        newStartsAt: proposed, newStatus: notice.statusWords.join("، ") || null, excerpt: text.slice(0, 4000), sourceDocumentId, createdById: user.id,
      },
    });
  });
  await logAudit(user, "COURT_NOTICE_READ", "CourtChange", change.id, { reference: change.caseReference, kind: change.kind }, change.caseId ?? undefined);
  return NextResponse.json({ change, notice }, { status: 201 });
});

/** Applies the change after the lawyer confirms it: the calendar moves and a WhatsApp draft is prepared. */
export const PATCH = route(officeRoles, async (user, request) => {
  const id = requireId(request);
  if (request.nextUrl.searchParams.get("dismiss")) {
    const change = await withDatabaseAccess(user, async (tx) => {
      const existing = await tx.courtChange.findFirst({ where: { id, status: CourtChangeStatus.PENDING } });
      if (!existing) throw new HttpError("التغيير غير موجود أو تمت معالجته.", 404);
      return tx.courtChange.update({ where: { id }, data: { status: CourtChangeStatus.DISMISSED, appliedById: user.id, appliedAt: new Date() } });
    });
    await logAudit(user, "COURT_CHANGE_DISMISSED", "CourtChange", id, undefined, change.caseId ?? undefined);
    return { change };
  }
  const input = await parseBody(request, applySchema, "راجع الموعد الجديد قبل الاعتماد.");
  const result = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.courtChange.findFirst({ where: { id, status: CourtChangeStatus.PENDING } });
    if (!existing) throw new HttpError("التغيير غير موجود أو تمت معالجته.", 404);
    const caseId = input.caseId ?? existing.caseId;
    if (!caseId) throw new HttpError("اختر القضية التي يخصها الإشعار.");
    const legalCase = await tx.legalCase.findFirst({ where: { id: caseId, deletedAt: null }, select: { id: true, caseNumber: true, clientId: true, client: { select: { name: true, whatsappOptOutAt: true } } } });
    if (!legalCase) throw new HttpError("القضية غير موجودة.", 404);
    const startsAt = input.newStartsAt ? new Date(input.newStartsAt) : existing.newStartsAt;
    let summary = "";
    if (startsAt) {
      const hearing = existing.hearingId && existing.caseId === caseId ? await tx.hearing.findFirst({ where: { id: existing.hearingId, deletedAt: null } }) : null;
      if (hearing) {
        await tx.hearing.update({ where: { id: hearing.id }, data: { startsAt } });
        summary = `تغيّر موعد جلسة القضية ${legalCase.caseNumber} من ${displayDateTime(hearing.startsAt)} إلى ${displayDateTime(startsAt)}`;
      } else {
        await tx.hearing.create({ data: { caseId, startsAt, purpose: "من إشعار المحكمة" } });
        summary = `حُددت جلسة للقضية ${legalCase.caseNumber} بتاريخ ${displayDateTime(startsAt)}`;
      }
    }
    if (input.status) {
      if (user.role !== "SENIOR_LAWYER") throw new HttpError("تغيير حالة القضية للمحامي صاحب المكتب.", 403);
      await tx.legalCase.update({ where: { id: caseId }, data: { status: input.status } });
    }
    await tx.caseUpdate.create({ data: { caseId, kind: "NOTIFICATION", occurredAt: new Date(), note: summary || `إشعار محكمة: ${existing.newStatus ?? "تحديث"}`, nextHearingAt: startsAt ?? undefined, createdById: user.id } });
    let messageId: string | null = null;
    if (input.notifyClient && startsAt && !legalCase.client.whatsappOptOutAt) {
      const message = await tx.message.create({
        data: { clientId: legalCase.clientId, caseId, status: "DRAFT", direction: "OUTBOUND", body: `السيد/ة ${legalCase.client.name} المحترم/ة، نعلمكم أن ${summary}. للاستفسار يرجى التواصل مع المكتب.` },
      });
      messageId = message.id;
    }
    const change = await tx.courtChange.update({ where: { id }, data: { caseId, status: CourtChangeStatus.APPLIED, appliedById: user.id, appliedAt: new Date(), newStartsAt: startsAt, messageId } });
    return { change, summary };
  });
  await logAudit(user, "COURT_CHANGE_APPLIED", "CourtChange", id, { summary: result.summary }, result.change.caseId ?? undefined);
  return result;
});
