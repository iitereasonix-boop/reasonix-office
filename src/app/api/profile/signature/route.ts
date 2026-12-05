import { z } from "zod";
import { parseBody, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";

const optional = (max: number) => z.string().trim().max(max).optional().transform((value) => value || null);
const schema = z.object({
  fullName: z.string().trim().min(2).max(120),
  jobTitle: optional(120),
  phone: z.union([z.string().trim().regex(/^\+?[0-9][0-9 ()-]{5,24}$/), z.literal("")]).optional().transform((value) => value || null),
  email: z.union([z.string().trim().email().max(200), z.literal("")]).optional().transform((value) => value || null),
  extra: optional(500),
  includeLogo: z.boolean().default(true),
});

// The signature is keyed by the signed-in account and nothing else: no route here accepts a user id,
// and the database policy returns or changes only the owner's row, whatever the role.

export const GET = route(staffRoles, async (user) => {
  const data = await withDatabaseAccess(user, async (tx) => ({
    signature: await tx.userSignature.findUnique({ where: { userId: user.id } }),
    logo: Boolean((await tx.officeSetting.findUnique({ where: { id: 1 }, select: { emailLogoMimeType: true } }))?.emailLogoMimeType),
  }));
  return { ...data, defaults: { fullName: user.name, email: user.email } };
});

export const PUT = route(staffRoles, async (user, request) => {
  const input = await parseBody(request, schema, "راجع الاسم ورقم الهاتف والبريد في التوقيع.");
  const signature = await withDatabaseAccess(user, (tx) => tx.userSignature.upsert({ where: { userId: user.id }, create: { ...input, userId: user.id }, update: input }));
  // The audit records that it changed, never what it says.
  await logAudit(user, "SIGNATURE_UPDATED", "UserSignature", user.id);
  return { signature };
});

export const DELETE = route(staffRoles, async (user) => {
  await withDatabaseAccess(user, (tx) => tx.userSignature.deleteMany({ where: { userId: user.id } }));
  await logAudit(user, "SIGNATURE_REMOVED", "UserSignature", user.id);
  return { ok: true };
});
