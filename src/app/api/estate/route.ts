import { NextResponse } from "next/server";
import { AssetStatus } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, requireId, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";

const heir = z.object({ type: z.literal("heir"), caseId: z.string().min(1), name: z.string().trim().min(2).max(160), relation: z.string().trim().min(2).max(80), share: z.string().trim().max(40).optional(), phone: z.string().trim().max(32).optional(), notes: z.string().trim().max(500).optional() });
const asset = z.object({ type: z.literal("asset"), caseId: z.string().min(1), kind: z.string().trim().min(2).max(80), description: z.string().trim().min(2).max(500), value: z.number().nonnegative().optional(), requiredDocuments: z.array(z.string().trim().min(2).max(120)).max(20).default([]), notes: z.string().trim().max(500).optional() });
const debt = z.object({ type: z.literal("debt"), caseId: z.string().min(1), creditor: z.string().trim().min(2).max(160), amount: z.number().positive(), notes: z.string().trim().max(500).optional() });
const createSchema = z.discriminatedUnion("type", [heir, asset, debt]);
const updateSchema = z.object({
  type: z.enum(["heir", "asset", "debt"]),
  status: z.string().optional(),
  documents: z.array(z.object({ name: z.string().trim().min(1).max(120), received: z.boolean() })).max(20).optional(),
  notes: z.string().trim().max(500).optional(),
  remove: z.boolean().optional(),
});

const omitType = <T extends { type: string }>(input: T): Omit<T, "type"> => Object.fromEntries(Object.entries(input).filter(([key]) => key !== "type")) as Omit<T, "type">;

/** The estate register of a case: heirs, assets with their papers and progress, and debts. */
export const GET = route(staffRoles, async (user, request) => {
  const caseId = request.nextUrl.searchParams.get("caseId");
  if (!caseId) throw new HttpError("اختر القضية.");
  return withDatabaseAccess(user, async (tx) => {
    const [heirs, assets, debts] = await Promise.all([
      tx.estateHeir.findMany({ where: { caseId, deletedAt: null }, orderBy: { createdAt: "asc" } }),
      tx.estateAsset.findMany({ where: { caseId, deletedAt: null }, orderBy: { createdAt: "asc" } }),
      tx.estateDebt.findMany({ where: { caseId, deletedAt: null }, orderBy: { createdAt: "asc" } }),
    ]);
    const value = assets.reduce((sum, item) => sum + Number(item.value ?? 0), 0);
    const owed = debts.filter((item) => item.status !== "PAID").reduce((sum, item) => sum + Number(item.amount), 0);
    return { heirs, assets, debts, totals: { assets: value, debts: owed, net: value - owed, open: assets.filter((item) => item.status !== AssetStatus.TRANSFERRED && item.status !== AssetStatus.CLOSED).length } };
  });
});

export const POST = route(staffRoles, async (user, request) => {
  const input = await parseBody(request, createSchema, "راجع بيانات السجل.");
  const created = await withDatabaseAccess(user, async (tx) => {
    if (!(await tx.legalCase.findFirst({ where: { id: input.caseId, deletedAt: null }, select: { id: true } }))) throw new HttpError("القضية غير موجودة أو غير متاحة لك.", 404);
    if (input.type === "heir") return tx.estateHeir.create({ data: omitType(input) });
    if (input.type === "asset") { const { requiredDocuments, ...data } = omitType(input); return tx.estateAsset.create({ data: { ...data, documents: requiredDocuments.map((name) => ({ name, received: false })) } }); }
    return tx.estateDebt.create({ data: omitType(input) });
  });
  await logAudit(user, `ESTATE_${input.type.toUpperCase()}_ADDED`, "Estate", created.id, undefined, input.caseId);
  return NextResponse.json({ item: created }, { status: 201 });
});

/** Moves an asset along (verifying → verified → in transfer → transferred → closed), ticks its papers, or settles a debt. */
export const PATCH = route(staffRoles, async (user, request) => {
  const id = requireId(request);
  const input = await parseBody(request, updateSchema, "راجع التعديل.");
  const caseId = await withDatabaseAccess(user, async (tx) => {
    const deletedAt = input.remove ? new Date() : undefined;
    if (input.type === "heir") {
      const item = await tx.estateHeir.findFirst({ where: { id, deletedAt: null } });
      if (!item) throw new HttpError("السجل غير موجود.", 404);
      await tx.estateHeir.update({ where: { id }, data: { notes: input.notes ?? item.notes, deletedAt } });
      return item.caseId;
    }
    if (input.type === "asset") {
      const item = await tx.estateAsset.findFirst({ where: { id, deletedAt: null } });
      if (!item) throw new HttpError("السجل غير موجود.", 404);
      const status = input.status && input.status in AssetStatus ? (input.status as AssetStatus) : undefined;
      if (input.status && !status) throw new HttpError("حالة الأصل غير معروفة.");
      await tx.estateAsset.update({ where: { id }, data: { status, documents: input.documents, notes: input.notes ?? item.notes, deletedAt } });
      return item.caseId;
    }
    const item = await tx.estateDebt.findFirst({ where: { id, deletedAt: null } });
    if (!item) throw new HttpError("السجل غير موجود.", 404);
    if (input.status && !["OPEN", "PAID", "DISPUTED"].includes(input.status)) throw new HttpError("حالة الدين غير معروفة.");
    await tx.estateDebt.update({ where: { id }, data: { status: input.status, notes: input.notes ?? item.notes, deletedAt } });
    return item.caseId;
  });
  await logAudit(user, `ESTATE_${input.type.toUpperCase()}_UPDATED`, "Estate", id, { status: input.status, removed: input.remove }, caseId);
  return { ok: true };
});
