// Turns an assistant answer into a Word file or a print-ready page the browser saves as PDF.
// The answer uses a small markdown subset: **bold**, "- " bullets, and [S#] source markers.

export type ExportSource = { id: string; label: string; detail?: string; href?: string };
export type ExportAnswer = {
  office: string;
  assistant: string;
  question?: string;
  answer: string;
  sources: ExportSource[];
  at: string;
};

type Segment = { text: string; bold?: boolean; cite?: number };
type Block = { kind: "heading" | "bullet" | "paragraph"; segments: Segment[] };

const dateLabel = (value: string) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(new Date(value)).replaceAll("-", "/");

/** Splits the answer into headings, bullets and paragraphs, with citation markers as numbers. */
function parse(answer: string, sources: ExportSource[]): Block[] {
  const number = (id: string) => sources.findIndex((source) => source.id === id) + 1;
  const segments = (line: string): Segment[] =>
    line.split(/(\*\*[^*]+\*\*|\s*\[S\d+\])/g).filter(Boolean).flatMap((part): Segment[] => {
      const cited = part.match(/^\s*\[(S\d+)\]$/);
      if (cited) {
        const index = number(cited[1]);
        return index ? [{ text: `[${index}]`, cite: index }] : [];
      }
      if (part.startsWith("**") && part.endsWith("**")) return [{ text: part.slice(2, -2), bold: true }];
      return [{ text: part }];
    });

  return answer.split("\n").filter((line) => line.trim()).map((line): Block => {
    const bullet = line.match(/^\s*[-•]\s+(.*)/);
    if (bullet) return { kind: "bullet", segments: segments(bullet[1]) };
    const heading = line.trim().match(/^\*\*([^*]+)\*\*:?$/);
    if (heading) return { kind: "heading", segments: [{ text: heading[1], bold: true }] };
    return { kind: "paragraph", segments: segments(line) };
  });
}

export function exportFileName(data: ExportAnswer, extension: string) {
  const topic = (data.question ?? data.assistant).replace(/\[Attached file:[^\]]*\]/g, "").replace(/[\\/:*?"<>|\n\r]+/g, " ").trim().slice(0, 60).trim();
  return `${topic || data.assistant} - ${dateLabel(data.at).replaceAll("/", "-")}.${extension}`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** A real .docx, right to left, with the sources and their links at the end. */
export async function downloadWord(data: ExportAnswer) {
  const { AlignmentType, Document, ExternalHyperlink, HeadingLevel, Packer, Paragraph, TextRun } = await import("docx");
  const font = { ascii: "Arial", hAnsi: "Arial", cs: "Arial" };
  const run = (text: string, options: { bold?: boolean; size?: number; color?: string; superScript?: boolean } = {}) =>
    new TextRun({ text, font, rightToLeft: true, bold: options.bold, boldComplexScript: options.bold, size: options.size ?? 24, sizeComplexScript: options.size ?? 24, color: options.color, superScript: options.superScript });
  const paragraph = (children: (InstanceType<typeof TextRun> | InstanceType<typeof ExternalHyperlink>)[], extra: Record<string, unknown> = {}) =>
    new Paragraph({ bidirectional: true, alignment: AlignmentType.START, spacing: { after: 140, line: 320 }, children, ...extra });

  const body = parse(data.answer, data.sources).map((block) => {
    const children = block.segments.map((segment) =>
      segment.cite ? run(segment.text, { superScript: true, color: "6D28D9" }) : run(segment.text, { bold: segment.bold || block.kind === "heading", size: block.kind === "heading" ? 28 : 24 }));
    if (block.kind === "bullet") return paragraph(children, { bullet: { level: 0 } });
    if (block.kind === "heading") return paragraph(children, { heading: HeadingLevel.HEADING_2, spacing: { before: 240, after: 120 } });
    return paragraph(children);
  });

  const sources = data.sources.length ? [
    paragraph([run("المصادر", { bold: true, size: 28 })], { heading: HeadingLevel.HEADING_2, spacing: { before: 360, after: 120 } }),
    ...data.sources.map((source, index) => paragraph([
      run(`${index + 1}. `),
      source.href?.startsWith("http")
        ? new ExternalHyperlink({ link: source.href, children: [new TextRun({ text: source.label, font, rightToLeft: true, size: 22, sizeComplexScript: 22, style: "Hyperlink" })] })
        : run(source.label, { size: 22 }),
      ...(source.detail ? [run(` (${source.detail})`, { size: 20, color: "666666" })] : []),
    ])),
  ] : [];

  const doc = new Document({
    creator: data.office,
    title: data.question?.slice(0, 120) || data.assistant,
    sections: [{
      properties: { page: { margin: { top: 1200, bottom: 1200, left: 1200, right: 1200 } } },
      children: [
        paragraph([run(data.office, { bold: true, size: 32 })], { alignment: AlignmentType.CENTER }),
        paragraph([run(`${data.assistant} · ${dateLabel(data.at)}`, { size: 20, color: "666666" })], { alignment: AlignmentType.CENTER, spacing: { after: 320 } }),
        ...(data.question ? [
          paragraph([run("الطلب", { bold: true, size: 26 })], { heading: HeadingLevel.HEADING_2 }),
          ...data.question.split("\n").filter((line) => line.trim()).map((line) => paragraph([run(line, { color: "444444" })])),
          paragraph([run("الجواب", { bold: true, size: 26 })], { heading: HeadingLevel.HEADING_2, spacing: { before: 280, after: 120 } }),
        ] : []),
        ...body,
        ...sources,
        paragraph([run("مسودة عمل للمراجعة من المحامي، وليست رأياً قانونياً نهائياً.", { size: 18, color: "888888" })], { spacing: { before: 400 } }),
      ],
    }],
  });
  download(await Packer.toBlob(doc), exportFileName(data, "docx"));
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

/**
 * Opens a print-ready copy and the print dialog, where "Save as PDF" keeps the Arabic text
 * correctly joined and selectable, which PDF libraries in the browser do not.
 */
export function printPdf(data: ExportAnswer) {
  const win = window.open("", "_blank");
  if (!win) throw new Error("اسمح للموقع بفتح النوافذ المنبثقة حتى تُحفظ نسخة PDF.");
  const inline = (segments: Segment[]) => segments.map((segment) =>
    segment.cite ? `<sup>${segment.cite}</sup>` : segment.bold ? `<strong>${escape(segment.text)}</strong>` : escape(segment.text)).join("");
  const blocks = parse(data.answer, data.sources);
  let html = "";
  let inList = false;
  for (const block of blocks) {
    if (block.kind === "bullet" && !inList) { html += "<ul>"; inList = true; }
    if (block.kind !== "bullet" && inList) { html += "</ul>"; inList = false; }
    html += block.kind === "bullet" ? `<li>${inline(block.segments)}</li>` : block.kind === "heading" ? `<h2>${inline(block.segments)}</h2>` : `<p>${inline(block.segments)}</p>`;
  }
  if (inList) html += "</ul>";
  const sources = data.sources.length
    ? `<h2>المصادر</h2><ol>${data.sources.map((source) => `<li>${source.href?.startsWith("http") ? `<a href="${escape(source.href)}">${escape(source.label)}</a><br><small>${escape(source.href)}</small>` : escape(source.label)}${source.detail ? ` <small>(${escape(source.detail)})</small>` : ""}</li>`).join("")}</ol>`
    : "";
  const question = data.question
    ? `<h2>الطلب</h2><div class="question">${data.question.split("\n").filter((line) => line.trim()).map((line) => `<p>${escape(line)}</p>`).join("")}</div><h2>الجواب</h2>`
    : "";

  win.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escape(exportFileName(data, "pdf").replace(/\.pdf$/, ""))}</title>
<style>
  @page { size: A4; margin: 18mm; }
  body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color: #111; font-size: 12.5pt; line-height: 1.75; margin: 0; }
  header { text-align: center; border-bottom: 2px solid #6d28d9; padding-bottom: 10px; margin-bottom: 18px; }
  header h1 { font-size: 18pt; margin: 0; }
  header p { color: #666; font-size: 10pt; margin: 4px 0 0; }
  h2 { font-size: 13.5pt; margin: 18px 0 6px; color: #3b0764; }
  p { margin: 0 0 8px; }
  ul, ol { margin: 0 0 10px; padding-inline-start: 22px; }
  li { margin-bottom: 4px; }
  sup { color: #6d28d9; font-size: 8pt; }
  .question { background: #f5f3ff; border-inline-start: 3px solid #6d28d9; padding: 8px 12px; color: #333; }
  a { color: #4c1d95; }
  small { color: #666; font-size: 9pt; word-break: break-all; }
  footer { margin-top: 28px; color: #888; font-size: 9pt; border-top: 1px solid #ddd; padding-top: 8px; }
</style></head><body>
<header><h1>${escape(data.office)}</h1><p>${escape(data.assistant)} · ${dateLabel(data.at)}</p></header>
${question}${html}${sources}
<footer>مسودة عمل للمراجعة من المحامي، وليست رأياً قانونياً نهائياً.</footer>
<script>window.onload = () => { window.focus(); window.print(); };</script>
</body></html>`);
  win.document.close();
}
