import { Role } from "@prisma/client";
import { z } from "zod";
import { HttpError, parseBody, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { splitArticles } from "@/lib/legal";
import { normalizeArabic } from "@/lib/text";
import { diffArticles } from "@/lib/workflows";

const watchSchema = z.object({ sourceId: z.string().min(1), watch: z.boolean() });
const revisionSchema = z.object({
  sourceId: z.string().min(1),
  text: z.string().trim().min(10).max(2_000_000),
  reference: z.string().trim().max(300).optional(),
  publishedAt: z.string().trim().max(40).optional(),
  effectiveAt: z.string().trim().max(40).optional(),
});

/** The laws the user follows, with every revision recorded for them; opening the list marks them seen. */
export const GET = route(staffRoles, async (user, request) => {
  const sourceId = request.nextUrl.searchParams.get("sourceId");
  return withDatabaseAccess(user, async (tx) => {
    if (sourceId) {
      const revisions = await tx.lawRevision.findMany({ where: { sourceId }, orderBy: { detectedAt: "desc" }, take: 20 });
      await tx.lawWatch.updateMany({ where: { userId: user.id, sourceId }, data: { lastSeenAt: new Date() } });
      return { revisions };
    }
    const watches = await tx.lawWatch.findMany({
      where: { userId: user.id, source: { deletedAt: null } },
      include: {
        source: {
          select: {
            id: true, title: true, reference: true, officialUrl: true, lastVerifiedAt: true,
            revisions: { orderBy: { detectedAt: "desc" }, take: 1, select: { id: true, detectedAt: true, publishedAt: true, effectiveAt: true, added: true, removed: true, changed: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    return { watches: watches.map((watch) => ({ ...watch, unseen: Boolean(watch.source.revisions[0] && watch.source.revisions[0].detectedAt > watch.lastSeenAt) })) };
  });
});

export const POST = route(staffRoles, async (user, request) => {
  const input = await parseBody(request, watchSchema, "اختر القانون.");
  await withDatabaseAccess(user, async (tx) => {
    if (!(await tx.legalSource.findFirst({ where: { id: input.sourceId, deletedAt: null }, select: { id: true } }))) throw new HttpError("القانون غير موجود.", 404);
    if (input.watch) await tx.lawWatch.upsert({ where: { userId_sourceId: { userId: user.id, sourceId: input.sourceId } }, create: { userId: user.id, sourceId: input.sourceId }, update: {} });
    else await tx.lawWatch.deleteMany({ where: { userId: user.id, sourceId: input.sourceId } });
  });
  return { watching: input.watch };
});

/**
 * Records a new text of a law (pasted from the official gazette or the bureau's site), compares it
 * article by article with the stored text, keeps the comparison, and replaces the stored articles.
 * The official sync script records revisions the same way.
 */
export const PUT = route([Role.SENIOR_LAWYER], async (user, request) => {
  const input = await parseBody(request, revisionSchema, "الصق النص الجديد للقانون.");
  const articles = splitArticles(input.text);
  if (!articles.length) throw new HttpError("لم أتعرف على مواد في النص. تأكد أنه يبدأ كل مادة بكلمة «المادة».");
  const revision = await withDatabaseAccess(user, async (tx) => {
    const source = await tx.legalSource.findFirst({ where: { id: input.sourceId, deletedAt: null }, select: { id: true, articles: { select: { number: true, text: true } } } });
    if (!source) throw new HttpError("القانون غير موجود.", 404);
    const changes = diffArticles(source.articles, articles);
    if (!changes.length) throw new HttpError("النص الجديد مطابق للنص المحفوظ؛ لا تعديل لتسجيله.", 409);
    const created = await tx.lawRevision.create({
      data: {
        sourceId: source.id, origin: "manual", recordedById: user.id, reference: input.reference, publishedAt: input.publishedAt, effectiveAt: input.effectiveAt,
        changes, added: changes.filter((item) => item.kind === "added").length, removed: changes.filter((item) => item.kind === "removed").length, changed: changes.filter((item) => item.kind === "changed").length,
      },
    });
    await tx.legalArticle.deleteMany({ where: { sourceId: source.id } });
    await tx.legalArticle.createMany({ data: articles.map((article) => ({ ...article, searchText: article.searchText ?? normalizeArabic(article.text), sourceId: source.id })) });
    await tx.legalSource.update({ where: { id: source.id }, data: { lastVerifiedAt: new Date(), ...(input.reference ? { reference: input.reference } : {}) } });
    return created;
  });
  await logAudit(user, "LAW_REVISION_RECORDED", "LegalSource", input.sourceId, { added: revision.added, removed: revision.removed, changed: revision.changed });
  return { revision };
});
