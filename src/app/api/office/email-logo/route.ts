import { Role } from "@prisma/client";
import { NextResponse } from "next/server";
import { HttpError, route, staffRoles } from "@/lib/api";
import { logAudit, withDatabaseAccess } from "@/lib/auth";
import { detectOfficePhotoMimeType } from "@/lib/office-photo";

const MAX_BYTES = 300 * 1024;

/** The office logo placed in email signatures; staff see it in the signature preview. */
export const GET = route(staffRoles, async (user) => {
  const logo = await withDatabaseAccess(user, (tx) => tx.officeSetting.findUnique({ where: { id: 1 }, select: { emailLogo: true, emailLogoMimeType: true } }));
  if (!logo?.emailLogo || !logo.emailLogoMimeType) throw new HttpError("لا يوجد شعار.", 404);
  return new NextResponse(new Uint8Array(logo.emailLogo), { headers: { "Content-Type": logo.emailLogoMimeType, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
});

export const POST = route([Role.SENIOR_LAWYER], async (user, request) => {
  const file = (await request.formData().catch(() => null))?.get("logo");
  if (!(file instanceof File)) throw new HttpError("اختر صورة الشعار.");
  if (file.size < 1 || file.size > MAX_BYTES) throw new HttpError("يجب ألا يتجاوز حجم الشعار 300 كيلوبايت، فهو يُرفق بكل رسالة.");
  const content = new Uint8Array(await file.arrayBuffer());
  const mimeType = detectOfficePhotoMimeType(content);
  if (!mimeType || mimeType === "image/webp") throw new HttpError("استخدم صورة PNG أو JPG، فكثير من برامج البريد لا تعرض WebP.");
  await withDatabaseAccess(user, (tx) => tx.officeSetting.update({ where: { id: 1 }, data: { emailLogo: content, emailLogoMimeType: mimeType } }));
  await logAudit(user, "EMAIL_LOGO_UPDATED", "OfficeSetting", "1", { mimeType, size: file.size });
  return { ok: true };
});

export const DELETE = route([Role.SENIOR_LAWYER], async (user) => {
  await withDatabaseAccess(user, (tx) => tx.officeSetting.update({ where: { id: 1 }, data: { emailLogo: null, emailLogoMimeType: null } }));
  await logAudit(user, "EMAIL_LOGO_REMOVED", "OfficeSetting", "1");
  return { ok: true };
});
