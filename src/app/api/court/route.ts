import { z } from "zod";
import { HttpError, parseBody, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { addDays } from "@/lib/dates";

const bundleSchema = z.object({ documentIds: z.array(z.string()).max(60), hearings: z.number().int().min(0).max(100), days: z.number().int().min(1).max(7) });

/**
 * Court mode: the day's hearings with each case's documents, so the lawyer picks what to carry
 * offline. The files themselves are fetched one by one and encrypted in the browser.
 */
export const GET = route(staffRoles, async (user, request) => {
  const day = request.nextUrl.searchParams.get("date") ?? new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Amman" });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new HttpError("التاريخ غير صالح.");
  const start = new Date(`${day}T00:00:00+03:00`);
  const hearings = await withDatabaseAccess(user, (tx) =>
    tx.hearing.findMany({
      where: { deletedAt: null, startsAt: { gte: start, lt: addDays(start, 1) }, legalCase: { deletedAt: null } },
      orderBy: { startsAt: "asc" },
      select: {
        id: true, startsAt: true, purpose: true, courtroom: true, judge: true,
        legalCase: {
          select: {
            id: true, caseNumber: true, title: true, mojCourt: true, courtCity: true, opposingParties: true, summary: true,
            client: { select: { name: true, phone: true } },
            documents: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, title: true, pageCount: true, mimeType: true, size: true, category: true } },
          },
        },
      },
    }),
  );
  return { date: day, hearings };
});

/** Logs what was taken offline; the content itself never leaves the browser unencrypted. */
export const POST = route(staffRoles, async (user, request) => {
  const input = await parseBody(request, bundleSchema, "راجع ما اخترته.");
  await logAudit(user, "COURT_BUNDLE_PREPARED", "User", user.id, input);
  return { ok: true };
});
