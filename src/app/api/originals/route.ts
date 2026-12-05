import { NextResponse } from "next/server";
import { OriginalAction, OriginalKind, OriginalStatus, Role } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { staffNames } from "@/lib/office-data";

const createSchema = z.object({
  caseId: z.string().min(1),
  kind: z.nativeEnum(OriginalKind),
  title: z.string().trim().min(2).max(200),
  deliveredBy: z.string().trim().min(2).max(160),
  receivedAt: z.string().datetime(),
  location: z.string().trim().min(2).max(200),
  notes: z.string().trim().max(1000).optional(),
});
const moveSchema = z.object({
  action: z.enum([OriginalAction.CHECKED_OUT, OriginalAction.CHECKED_IN, OriginalAction.MOVED, OriginalAction.RETURNED_TO_CLIENT]),
  person: z.string().trim().max(160).optional(),
  location: z.string().trim().max(200).optional(),
  note: z.string().trim().max(500).optional(),
  at: z.string().datetime().optional(),
});

const nextStatus: Record<string, OriginalStatus> = {
  CHECKED_OUT: OriginalStatus.CHECKED_OUT, CHECKED_IN: OriginalStatus.IN_OFFICE, MOVED: OriginalStatus.IN_OFFICE, RETURNED_TO_CLIENT: OriginalStatus.RETURNED,
};

export const GET = route(staffRoles, async (user, request) => {
  const params = request.nextUrl.searchParams;
  const id = params.get("id");
  const caseId = params.get("caseId") ?? undefined;
  const status = params.get("status") as OriginalStatus | null;
  const originals = await withDatabaseAccess(user, (tx) =>
    tx.originalDocument.findMany({
      where: { deletedAt: null, id: id ?? undefined, caseId, status: status && status in OriginalStatus ? status : undefined, legalCase: { deletedAt: null } },
      include: {
        movements: { orderBy: { at: "asc" } },
        legalCase: { select: { id: true, caseNumber: true, title: true, client: { select: { name: true } } } },
      },
      orderBy: { receivedAt: "desc" },
      take: 500,
    }),
  );
  if (id && !originals.length) throw new HttpError("الأصل غير موجود أو غير متاح لك.", 404);
  const names = await staffNames(originals.flatMap((item) => [item.receivedById, ...item.movements.map((move) => move.recordedById)]));
  const named = originals.map((item) => ({
    ...item,
    receivedByName: names.get(item.receivedById) ?? "—",
    movements: item.movements.map((move) => ({ ...move, recordedByName: names.get(move.recordedById) ?? "—" })),
  }));
  return id ? { original: named[0] } : { originals: named };
});

/** Registers an original received from the client, with its first custody entry. */
export const POST = route(staffRoles, async (user, request) => {
  const input = await parseBody(request, createSchema, "راجع بيانات الأصل: النوع والوصف ومن سلّمه ومكان حفظه.");
  const original = await withDatabaseAccess(user, async (tx) => {
    const legalCase = await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true } });
    if (!legalCase) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    const receivedAt = new Date(input.receivedAt);
    const created = await tx.originalDocument.create({ data: { ...input, receivedAt, receivedById: user.id } });
    await tx.originalMovement.create({ data: { originalId: created.id, action: OriginalAction.RECEIVED, person: input.deliveredBy, location: input.location, at: receivedAt, recordedById: user.id } });
    return created;
  });
  await logAudit(user, "ORIGINAL_RECEIVED", "OriginalDocument", original.id, { title: original.title }, original.caseId);
  return NextResponse.json({ original }, { status: 201 });
});

/** Records a movement: taken out, brought back, moved, or handed back to the client. */
export const PATCH = route(staffRoles, async (user, request) => {
  const id = requireId(request);
  const input = await parseBody(request, moveSchema, "راجع بيانات الحركة.");
  if ((input.action === OriginalAction.CHECKED_OUT || input.action === OriginalAction.RETURNED_TO_CLIENT) && !input.person) throw new HttpError("اكتب اسم من استلم الأصل.");
  if (input.action === OriginalAction.MOVED && !input.location) throw new HttpError("اكتب مكان الحفظ الجديد.");
  const result = await withDatabaseAccess(user, async (tx) => {
    const original = await tx.originalDocument.findFirst({ where: { id, deletedAt: null } });
    if (!original) throw new HttpError("الأصل غير موجود.", 404);
    if (original.status === OriginalStatus.RETURNED) throw new HttpError("سُلّم هذا الأصل للموكل وأُقفل سجله.", 409);
    if (input.action === OriginalAction.CHECKED_IN && original.status !== OriginalStatus.CHECKED_OUT) throw new HttpError("الأصل موجود في المكتب أصلاً.", 409);
    if (input.action === OriginalAction.CHECKED_OUT && original.status === OriginalStatus.CHECKED_OUT) throw new HttpError(`الأصل خارج المكتب حالياً مع ${original.holder ?? "شخص آخر"}.`, 409);
    const movement = await tx.originalMovement.create({
      data: { originalId: id, action: input.action, person: input.person, location: input.location, note: input.note, at: input.at ? new Date(input.at) : new Date(), recordedById: user.id },
    });
    await tx.originalDocument.update({
      where: { id },
      data: {
        status: nextStatus[input.action],
        holder: input.action === OriginalAction.CHECKED_OUT ? input.person : input.action === OriginalAction.RETURNED_TO_CLIENT ? input.person : null,
        ...(input.location ? { location: input.location } : {}),
      },
    });
    return { movement, caseId: original.caseId };
  });
  await logAudit(user, `ORIGINAL_${input.action}`, "OriginalDocument", id, { person: input.person }, result.caseId);
  return { movement: result.movement };
});

export const DELETE = route([Role.SENIOR_LAWYER], async (user, request) => {
  const id = requireId(request);
  const original = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.originalDocument.findFirst({ where: { id, deletedAt: null }, select: { id: true, caseId: true } });
    if (!existing) throw new HttpError("الأصل غير موجود.", 404);
    await tx.originalDocument.update({ where: { id }, data: { deletedAt: new Date() } });
    return existing;
  });
  await logAudit(user, "ORIGINAL_DELETED", "OriginalDocument", id, undefined, original.caseId);
  return { ok: true };
});
