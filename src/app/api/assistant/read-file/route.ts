import { HttpError, rateLimit, route, staffRoles } from "@/lib/api";
import { MAX_DOCUMENT_BYTES, extractPages } from "@/lib/documents";
import { aiAllowed } from "@/lib/settings";

export const dynamic = "force-dynamic";

const MAX_ASSISTANT_FILE_TEXT = 180_000;

export const POST = route(staffRoles, async (user, request) => {
  if (!rateLimit(`assistant-file:${user.id}`, 20, 60_000)) throw new HttpError("خفف رفع الملفات شوي وحاول بعد دقيقة.", 429);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) throw new HttpError("اختَر ملفاً أولاً.");
  if (file.size > MAX_DOCUMENT_BYTES) throw new HttpError("حجم الملف لازم يكون 15 ميغابايت أو أقل.");

  const content = Buffer.from(await file.arrayBuffer());
  const pages = await extractPages(content, file.type || "application/octet-stream", await aiAllowed(user), file.name).catch((error: unknown) => {
    console.error(error);
    return [];
  });
  const text = pages.map((page) => `[Page ${page.page}]\n${page.text}`).join("\n\n");
  if (text.length > MAX_ASSISTANT_FILE_TEXT) throw new HttpError("النص المستخرج أكبر من الحد المسموح. قسّم الملف إلى ملفات أصغر.");

  return {
    file: { name: file.name, type: file.type || "application/octet-stream", size: file.size },
    pages: pages.map(({ page }) => page),
    text,
    needsManualReview: text.includes("[unclear]"),
    hasReadableText: Boolean(text.trim()),
  };
});
