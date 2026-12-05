import { NextResponse } from "next/server";
import { DraftStatus, FilingKind, FilingStatus, Role } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { staffNames } from "@/lib/office-data";

const createSchema = z.object({
  caseId: z.string().min(1),
  draftId: z.string().optional(),
  title: z.string().trim().min(2).max(200),
  kind: z.nativeEnum(FilingKind).default(FilingKind.MEMO),
  court: z.string().trim().max(160).optional(),
  dueAt: z.string().datetime().optional(),
  notes: z.string().trim().max(1000).optional(),
});
const updateSchema = z.object({
  status: z.nativeEnum(FilingStatus).optional(),
  filedAt: z.string().datetime().optional(),
  incomingNumber: z.string().trim().max(80).optional(),
  receiptDocumentId: z.string().optional(),
  dueAt: z.string().datetime().nullable().optional(),
  notes: z.string().trim().max(1000).optional(),
});

/** Filings, plus approved drafts that were never recorded as filed, so nothing ready is forgotten. */
export const GET = route(staffRoles, async (user, request) => {
  const caseId = request.nextUrl.searchParams.get("caseId") ?? undefined;
  const data = await withDatabaseAccess(user, async (tx) => {
    const filings = await tx.filing.findMany({
      where: { deletedAt: null, caseId, legalCase: { deletedAt: null } },
      include: { legalCase: { select: { id: true, caseNumber: true, title: true } } },
      orderBy: [{ status: "asc" }, { dueAt: "asc" }, { createdAt: "desc" }],
      take: 500,
    });
    const tracked = new Set(filings.map((item) => item.draftId).filter(Boolean));
    const approved = await tx.legalDraft.findMany({
      where: { deletedAt: null, caseId, status: DraftStatus.APPROVED, legalCase: { deletedAt: null } },
      select: { id: true, title: true, kind: true, reviewedAt: true, legalCase: { select: { id: true, caseNumber: true } } },
      orderBy: { reviewedAt: "desc" },
      take: 200,
    });
    return { filings, untracked: approved.filter((draft) => !tracked.has(draft.id)) };
  });
  const names = await staffNames(data.filings.flatMap((item) => [item.createdById, item.filedById]));
  return { ...data, filings: data.filings.map((item) => ({ ...item, filedByName: item.filedById ? names.get(item.filedById) ?? "—" : null, createdByName: names.get(item.createdById) ?? "—" })) };
});

export const POST = route(staffRoles, async (user, request) => {
  const input = await parseBody(request, createSchema, "راجع عنوان المذكرة أو الطلب.");
  const filing = await withDatabaseAccess(user, async (tx) => {
    const legalCase = await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true } });
    if (!legalCase) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    if (input.draftId && !(await tx.legalDraft.findFirst({ where: { id: input.draftId, caseId: input.caseId, deletedAt: null }, select: { id: true } }))) throw new HttpError("المسودة غير موجودة في هذه القضية.", 404);
    return tx.filing.create({ data: { ...input, dueAt: input.dueAt ? new Date(input.dueAt) : undefined, createdById: user.id } });
  });
  await logAudit(user, "FILING_CREATED", "Filing", filing.id, { title: filing.title }, filing.caseId);
  return NextResponse.json({ filing }, { status: 201 });
});

/** Recording a filing as lodged needs its date and incoming number, so the team can trust the status. */
export const PATCH = route(staffRoles, async (user, request) => {
  const id = requireId(request);
  const input = await parseBody(request, updateSchema, "راجع بيانات الإيداع.");
  const filing = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.filing.findFirst({ where: { id, deletedAt: null } });
    if (!existing) throw new HttpError("الإيداع غير موجود.", 404);
    const filed = input.status === FilingStatus.FILED;
    if (filed && (!input.filedAt || !input.incomingNumber)) throw new HttpError("لتسجيل الإيداع أدخل تاريخه ورقم الوارد.");
    if (input.receiptDocumentId && !(await tx.document.findFirst({ where: { id: input.receiptDocumentId, caseId: existing.caseId, deletedAt: null }, select: { id: true } }))) throw new HttpError("إيصال التقديم غير موجود في ملف القضية.", 404);
    return tx.filing.update({
      where: { id },
      data: {
        ...input,
        filedAt: input.filedAt ? new Date(input.filedAt) : undefined,
        dueAt: input.dueAt === undefined ? undefined : input.dueAt ? new Date(input.dueAt) : null,
        ...(filed ? { filedById: user.id } : {}),
      },
    });
  });
  await logAudit(user, input.status === FilingStatus.FILED ? "FILING_FILED" : "FILING_UPDATED", "Filing", id, { status: input.status, incomingNumber: input.incomingNumber }, filing.caseId);
  return { filing };
});

export const DELETE = route([Role.SENIOR_LAWYER], async (user, request) => {
  const id = requireId(request);
  const filing = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.filing.findFirst({ where: { id, deletedAt: null }, select: { id: true, caseId: true } });
    if (!existing) throw new HttpError("الإيداع غير موجود.", 404);
    await tx.filing.update({ where: { id }, data: { deletedAt: new Date() } });
    return existing;
  });
  await logAudit(user, "FILING_DELETED", "Filing", id, undefined, filing.caseId);
  return { ok: true };
});
