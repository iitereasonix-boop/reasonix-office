import { NextResponse } from "next/server";
import { ClaimEntryKind, Role } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { staffNames } from "@/lib/office-data";
import { claimStatement } from "@/lib/workflows";

const claimSchema = z.object({
  caseId: z.string().min(1),
  title: z.string().trim().min(2).max(200),
  principal: z.number().positive().max(1e12),
  startsOn: z.string().datetime(),
  annualRate: z.number().min(0).max(100).default(0),
  rateBasis: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(1000).optional(),
});
const entrySchema = z.object({ claimId: z.string().min(1), kind: z.nativeEnum(ClaimEntryKind), on: z.string().datetime(), amount: z.number().positive().max(1e12), description: z.string().trim().max(300).optional() });
const approveSchema = z.object({ claimId: z.string().min(1), asOf: z.string().datetime() });

const asNumbers = (claim: { principal: unknown; annualRate: unknown; startsOn: Date; entries: { kind: ClaimEntryKind; on: Date; amount: unknown; description: string | null }[] }) => ({
  principal: Number(claim.principal), annualRate: Number(claim.annualRate), startsOn: claim.startsOn,
  entries: claim.entries.map((entry) => ({ kind: entry.kind, on: entry.on, amount: Number(entry.amount), description: entry.description })),
});

/** The case's claims with a live statement as of ?asOf (default today), and the statements already approved. */
export const GET = route(staffRoles, async (user, request) => {
  const params = request.nextUrl.searchParams;
  const asOf = params.get("asOf") ? new Date(params.get("asOf") as string) : new Date();
  if (Number.isNaN(asOf.getTime())) throw new HttpError("تاريخ الكشف غير صالح.");
  const statementId = params.get("statement");
  if (statementId) {
    const statement = await withDatabaseAccess(user, (tx) => tx.claimStatement.findFirst({
      where: { id: statementId },
      include: { claim: { select: { title: true, principal: true, annualRate: true, rateBasis: true, startsOn: true, legalCase: { select: { caseNumber: true, title: true, client: { select: { name: true } } } } } } },
    }));
    if (!statement) throw new HttpError("الكشف غير موجود.", 404);
    const names = await staffNames([statement.approvedById]);
    return { statement: { ...statement, approvedByName: names.get(statement.approvedById) ?? "—" } };
  }
  const claims = await withDatabaseAccess(user, (tx) => tx.moneyClaim.findMany({
    where: { caseId: params.get("caseId") ?? undefined, deletedAt: null, legalCase: { deletedAt: null } },
    include: { entries: { orderBy: { on: "asc" } }, statements: { orderBy: { approvedAt: "desc" }, select: { id: true, asOf: true, total: true, approvedById: true, approvedAt: true } } },
    orderBy: { createdAt: "desc" },
  }));
  const names = await staffNames(claims.flatMap((claim) => claim.statements.map((item) => item.approvedById)));
  return {
    asOf,
    claims: claims.map((claim) => ({
      ...claim,
      computed: claimStatement(asNumbers(claim), asOf),
      statements: claim.statements.map((item) => ({ ...item, approvedByName: names.get(item.approvedById) ?? "—" })),
    })),
  };
});

/** Creates a claim; ?action=entry adds a payment or fee; ?action=approve freezes a statement signed by a lawyer. */
export const POST = route(staffRoles, async (user, request) => {
  const action = request.nextUrl.searchParams.get("action");
  if (action === "entry") {
    const input = await parseBody(request, entrySchema, "راجع نوع القيد وتاريخه ومبلغه.");
    const entry = await withDatabaseAccess(user, async (tx) => {
      const claim = await tx.moneyClaim.findFirst({ where: { id: input.claimId, deletedAt: null }, select: { id: true, caseId: true, startsOn: true } });
      if (!claim) throw new HttpError("المطالبة غير موجودة.", 404);
      if (new Date(input.on) < claim.startsOn) throw new HttpError("تاريخ القيد قبل تاريخ استحقاق الدين.");
      return { created: await tx.claimEntry.create({ data: { ...input, on: new Date(input.on), createdById: user.id } }), caseId: claim.caseId };
    });
    await logAudit(user, "CLAIM_ENTRY_ADDED", "MoneyClaim", input.claimId, { kind: input.kind, amount: input.amount }, entry.caseId);
    return NextResponse.json({ entry: entry.created }, { status: 201 });
  }
  if (action === "approve") {
    if (user.role === Role.SECRETARY) throw new HttpError("يعتمد كشف الاحتساب محامٍ.", 403);
    const input = await parseBody(request, approveSchema, "حدد تاريخ الكشف.");
    const statement = await withDatabaseAccess(user, async (tx) => {
      const claim = await tx.moneyClaim.findFirst({ where: { id: input.claimId, deletedAt: null }, include: { entries: true } });
      if (!claim) throw new HttpError("المطالبة غير موجودة.", 404);
      const asOf = new Date(input.asOf);
      const computed = claimStatement(asNumbers(claim), asOf);
      const created = await tx.claimStatement.create({
        data: { claimId: claim.id, asOf, total: computed.totals.total, lines: { ...computed, principal: Number(claim.principal), annualRate: Number(claim.annualRate), rateBasis: claim.rateBasis }, approvedById: user.id },
      });
      return { created, caseId: claim.caseId };
    });
    await logAudit(user, "CLAIM_STATEMENT_APPROVED", "ClaimStatement", statement.created.id, { total: Number(statement.created.total) }, statement.caseId);
    return NextResponse.json({ statement: statement.created }, { status: 201 });
  }
  const input = await parseBody(request, claimSchema, "راجع أصل الدين وتاريخ استحقاقه.");
  const claim = await withDatabaseAccess(user, async (tx) => {
    if (!(await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true } }))) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    return tx.moneyClaim.create({ data: { ...input, startsOn: new Date(input.startsOn), createdById: user.id } });
  });
  await logAudit(user, "CLAIM_CREATED", "MoneyClaim", claim.id, { principal: input.principal }, claim.caseId);
  return NextResponse.json({ claim }, { status: 201 });
});

/** Removes a mistaken entry. Approved statements keep the figures they were approved with. */
export const DELETE = route(staffRoles, async (user, request) => {
  const id = requireId(request);
  const entry = await withDatabaseAccess(user, async (tx) => {
    const existing = await tx.claimEntry.findFirst({ where: { id }, include: { claim: { select: { caseId: true } } } });
    if (!existing) throw new HttpError("القيد غير موجود.", 404);
    await tx.claimEntry.delete({ where: { id } });
    return existing;
  });
  await logAudit(user, "CLAIM_ENTRY_DELETED", "MoneyClaim", entry.claimId, { amount: Number(entry.amount) }, entry.claim.caseId);
  return { ok: true };
});
