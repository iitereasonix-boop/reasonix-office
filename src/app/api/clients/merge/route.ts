import { z } from "zod";
import { HttpError, officeRoles, parseBody, route } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { findDuplicates, mergedAliases } from "@/lib/workflows";

const schema = z.object({ keepId: z.string().min(1), mergeId: z.string().min(1) });

/** Pairs of client records that look like the same party, with what each one carries. */
export const GET = route(officeRoles, async (user) => {
  const clients = await withDatabaseAccess(user, (tx) =>
    tx.client.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, phone: true, aliases: true, address: true, createdAt: true, _count: { select: { cases: true, messages: true } } },
      take: 5000,
    }),
  );
  const pairs = findDuplicates(clients).slice(0, 100);
  const byId = new Map(clients.map((client) => [client.id, client]));
  return { pairs: pairs.map((pair) => ({ a: byId.get(pair.a.id), b: byId.get(pair.b.id), score: pair.score, reason: pair.reason })) };
});

/**
 * Folds one record into another: cases, messages, approvals and reports move over, the other
 * names become aliases, empty details are filled in, and the merged record is retired, not deleted.
 */
export const POST = route(officeRoles, async (user, request) => {
  const { keepId, mergeId } = await parseBody(request, schema, "اختر السجل الذي يبقى والسجل الذي يُدمج فيه.");
  if (keepId === mergeId) throw new HttpError("اختر سجلين مختلفين.");
  const result = await withDatabaseAccess(user, async (tx) => {
    await tx.$queryRaw`SELECT set_config('app.merge', 'on', true)`;
    const [keep, merge] = await Promise.all([
      tx.client.findFirst({ where: { id: keepId, deletedAt: null } }),
      tx.client.findFirst({ where: { id: mergeId, deletedAt: null } }),
    ]);
    if (!keep || !merge) throw new HttpError("أحد السجلين غير موجود.", 404);
    if (keep.userId && merge.userId) throw new HttpError("لكل من السجلين حساب في بوابة العملاء؛ أوقف أحدهما أولاً.", 409);
    const moved = {
      cases: (await tx.legalCase.updateMany({ where: { clientId: mergeId }, data: { clientId: keepId } })).count,
      messages: (await tx.message.updateMany({ where: { clientId: mergeId }, data: { clientId: keepId } })).count,
      approvals: (await tx.clientApproval.updateMany({ where: { clientId: mergeId }, data: { clientId: keepId } })).count,
    };
    const reports = await tx.clientReport.findMany({ where: { clientId: mergeId }, select: { id: true, month: true } });
    const keptMonths = new Set((await tx.clientReport.findMany({ where: { clientId: keepId }, select: { month: true } })).map((item) => item.month));
    for (const report of reports) if (!keptMonths.has(report.month)) await tx.clientReport.update({ where: { id: report.id }, data: { clientId: keepId } });
    // Groups belong to the senior lawyer; for anyone else this moves nothing and the group keeps the old id.
    await tx.caseGroup.updateMany({ where: { clientId: mergeId }, data: { clientId: keepId } });
    await tx.client.update({ where: { id: mergeId }, data: { deletedAt: new Date(), mergedIntoId: keepId, userId: null } });
    await tx.client.update({
      where: { id: keepId },
      data: {
        aliases: mergedAliases(keep, merge),
        phone: keep.phone || merge.phone,
        address: keep.address ?? merge.address,
        nationalId: keep.nationalId ?? merge.nationalId,
        notes: [keep.notes, merge.notes && `من السجل المدموج «${merge.name}»: ${merge.notes}`].filter(Boolean).join("\n") || null,
        userId: keep.userId ?? merge.userId,
        whatsappOptOutAt: keep.whatsappOptOutAt ?? merge.whatsappOptOutAt,
      },
    });
    return { moved, keepName: keep.name, mergeName: merge.name };
  });
  await logAudit(user, "CLIENTS_MERGED", "Client", keepId, { mergedId: mergeId, mergedName: result.mergeName, ...result.moved });
  return result;
});
