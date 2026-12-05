// Email signatures, built the same way for the preview in the browser and for the message sent.
// Pure functions only: no database here.

export type SignatureFields = { fullName: string; jobTitle?: string | null; phone?: string | null; email?: string | null; extra?: string | null; includeLogo?: boolean };

export const LOGO_CID = "office-logo@signature";

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] as string);

/** The signature's lines, in the order they appear. */
export function signatureLines(fields: SignatureFields) {
  return [
    fields.fullName,
    fields.jobTitle,
    fields.phone ? `هاتف: ${fields.phone}` : null,
    fields.email,
    ...(fields.extra ?? "").split("\n"),
  ].map((line) => line?.trim()).filter((line): line is string => Boolean(line));
}

/** The office's general signature is free text, one line per line. */
export const officeSignatureLines = (text: string | null | undefined) => (text ?? "").split("\n").map((line) => line.trim()).filter(Boolean);

export const signatureText = (lines: string[]) => (lines.length ? `\n\n-- \n${lines.join("\n")}` : "");

/** The message as the recipient reads it: the lawyer's text, then the signature, in plain text and HTML. */
export function composeEmail(body: string, lines: string[], logo: boolean) {
  const text = `${body.trim()}${signatureText(lines)}`;
  const paragraphs = escapeHtml(body.trim()).replace(/\r?\n/g, "<br>");
  const signature = lines.length
    ? `<table role="presentation" dir="rtl" style="margin-top:18px;border-top:1px solid #ddd;padding-top:10px;font-family:Tahoma,Arial,sans-serif;font-size:13px;color:#333"><tr>${
      logo ? `<td style="vertical-align:top;padding-left:12px"><img src="cid:${LOGO_CID}" alt="" style="max-height:60px;max-width:140px"></td>` : ""
    }<td style="vertical-align:top;line-height:1.7">${lines.map((line, index) => (index === 0 ? `<b>${escapeHtml(line)}</b>` : escapeHtml(line))).join("<br>")}</td></tr></table>`
    : "";
  const html = `<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:14px;line-height:1.8;color:#111">${paragraphs}${signature}</div>`;
  return { text, html };
}
