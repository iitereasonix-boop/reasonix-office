import { NextResponse } from "next/server";
import { Role, ServiceMethod, ServiceResult } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { staffNames } from "@/lib/office-data";
import { serviceState } from "@/lib/workflows";

const partySchema = z.object({
  caseId: z.string().min(1),
  name: z.string().trim().min(2).max(160),
  role: z.string().trim().min(2).max(80),
  address: z.string().trim().max(300).optional(),
});
const attemptSchema = z.object({
  partyId: z.string().min(1),
  method: z.nativeEnum(ServiceMethod),
  attemptedAt: z.string().datetime(),
  result: z.nativeEnum(ServiceResult),
  proofDocumentId: z.string().optional(),
  notes: z.string().trim().max(1000).optional(),
});

export const GET = route(staffRoles, async (user, request) => {
  const caseId = request.nextUrl.searchParams.get("caseId") ?? undefined;
  const parties = await withDatabaseAccess(user, (tx) =>
    tx.serviceParty.findMany({
      where: { deletedAt: null, caseId, legalCase: { deletedAt: null, archivedAt: caseId ? undefined : null } },
      include: { attempts: { orderBy: { attemptedAt: "asc" } }, legalCase: { select: { id: true, caseNumber: true, title: true } } },
      orderBy: { createdAt: "asc" },
      take: 1000,
    }),
  );
  const names = await staffNames(parties.flatMap((party) => party.attempts.map((attempt) => attempt.recordedById)));
  return {
    parties: parties.map((party) => ({
      ...party,
      state: serviceState(party),
      attempts: party.attempts.map((attempt) => ({ ...attempt, recordedByName: names.get(attempt.recordedById) ?? "—" })),
    })),
  };
});

/** Adds a party to serve, or (with ?action=attempt) records an attempt and its result. */
export const POST = route(staffRoles, async (user, request) => {
  if (request.nextUrl.searchParams.get("action") === "attempt") {
    const input = await parseBody(request, attemptSchema, "راجع طريقة التبليغ وتاريخه ونتيجته.");
    const result = await withDatabaseAccess(user, async (tx) => {
      const party = await tx.serviceParty.findFirst({ where: { id: input.partyId, deletedAt: null }, select: { id: true, caseId: true, servedAt: true } });
      if (!party) throw new HttpError("الطرف غير موجود.", 404);
      if (input.proofDocumentId && !(await tx.document.findFirst({ where: { id: input.proofDocumentId, caseId: party.caseId, deletedAt: null }, select: { id: true } }))) throw new HttpError("مستند الإثبات غير موجود في ملف القضية.", 404);
      const attempt = await tx.serviceAttempt.create({ data: { ...input, attemptedAt: new Date(input.attemptedAt), recordedById: user.id } });
      if (input.result === ServiceResult.SERVED && !party.servedAt) await tx.serviceParty.update({ where: { id: party.id }, data: { servedAt: new Date(input.attemptedAt) } });
      return { attempt, caseId: party.caseId };
    });
    await logAudit(user, "SERVICE_ATTEMPT", "ServiceParty", input.partyId, { method: input.method, result: input.result }, result.caseId);
    return NextResponse.json({ attempt: result.attempt }, { status: 201 });
  }
  const input = await parseBody(request, partySchema, "اكتب اسم الطرف وصفته.");
  const party = await withDatabaseAccess(user, async (tx) => {
    if (!(await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true } }))) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    return tx.serviceParty.create({ data: input });
  });
  await logAudit(user, "SERVICE_PARTY_ADDED", "ServiceParty", party.id, { name: party.name }, party.caseId);
  return NextResponse.json({ party }, { status: 201 });
});

export const DELETE = route([Role.SENIOR_LAWYER, Role.SECRETARY], async (user, request) => {
  const id = requireId(request);
  const party = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.serviceParty.findFirst({ where: { id, deletedAt: null }, select: { id: true, caseId: true } });
    if (!existing) throw new HttpError("الطرف غير موجود.", 404);
    await tx.serviceParty.update({ where: { id }, data: { deletedAt: new Date() } });
    return existing;
  });
  await logAudit(user, "SERVICE_PARTY_REMOVED", "ServiceParty", id, undefined, party.caseId);
  return { ok: true };
});
