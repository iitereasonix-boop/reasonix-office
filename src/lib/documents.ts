import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { inflateRawSync } from "node:zlib";
import { z } from "zod";
import { CLAUDE_MODEL, claudeClient, compatibleProvider } from "@/lib/assistant/client";
import { chatCompletion } from "@/lib/assistant/providers";
import { htmlToText } from "@/lib/assistant/web";
import { normalizeArabic } from "@/lib/text";

export const MAX_DOCUMENT_BYTES = 15 * 1024 * 1024;
export const ALLOWED_DOCUMENT_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/json": "json",
  "application/xml": "xml",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/zip": "zip",
  "image/gif": "gif",
  "application/msword": "doc",
  "application/vnd.ms-excel": "xls",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.oasis.opendocument.text": "odt",
  "application/vnd.oasis.opendocument.spreadsheet": "ods",
  "application/vnd.oasis.opendocument.presentation": "odp",
  "application/rtf": "rtf",
  "text/rtf": "rtf",
  "text/html": "html",
  "text/markdown": "md",
  "message/rfc822": "eml",
  "application/vnd.ms-outlook": "msg",
};
export const DOCUMENT_ACCEPT = Object.keys(ALLOWED_DOCUMENT_TYPES).join(",");
const WORD_SECTION_CHARS = 3000;

export type ExtractedPage = { page: number; text: string; searchText: string };

const toPage = (text: string, index: number): ExtractedPage => ({
  page: index + 1,
  text: text.trim(),
  searchText: normalizeArabic(text),
});

const scannedPages = z.object({ pages: z.array(z.string()) });

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf", txt: "text/plain", csv: "text/csv", tsv: "text/tab-separated-values", json: "application/json",
  xml: "application/xml", html: "text/html", htm: "text/html", md: "text/markdown", rtf: "application/rtf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  zip: "application/zip", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  doc: "application/msword", dot: "application/msword", xls: "application/vnd.ms-excel", ppt: "application/vnd.ms-powerpoint",
  msg: "application/vnd.ms-outlook", eml: "message/rfc822",
  odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet", odp: "application/vnd.oasis.opendocument.presentation",
  docm: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", dotx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsm: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", pptm: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

const LEGACY_OFFICE = new Set(["doc", "dot", "xls", "ppt", "msg"]);

function extensionOf(fileName: string) {
  return fileName.split(/[?#]/, 1)[0].split(".").pop()?.toLowerCase() ?? "";
}

function mimeForName(fileName: string) {
  return MIME_BY_EXTENSION[extensionOf(fileName)] ?? "application/octet-stream";
}

function decodeXml(value: string) {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_match, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
}

function zipEntries(content: Buffer) {
  const end = content.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > content.length) throw new Error("Invalid ZIP file");
  const count = content.readUInt16LE(end + 10);
  let cursor = content.readUInt32LE(end + 16);
  const entries = new Map<string, Buffer>();
  let totalBytes = 0;
  for (let index = 0; index < count; index += 1) {
    if (cursor + 46 > content.length || content.readUInt32LE(cursor) !== 0x02014b50) throw new Error("Invalid ZIP directory");
    const method = content.readUInt16LE(cursor + 10);
    const compressedSize = content.readUInt32LE(cursor + 20);
    const nameLength = content.readUInt16LE(cursor + 28);
    const extraLength = content.readUInt16LE(cursor + 30);
    const commentLength = content.readUInt16LE(cursor + 32);
    const localOffset = content.readUInt32LE(cursor + 42);
    const name = content.toString("utf8", cursor + 46, cursor + 46 + nameLength);
    cursor += 46 + nameLength + extraLength + commentLength;
    if (!name || name.endsWith("/")) continue;
    if (localOffset + 30 > content.length || content.readUInt32LE(localOffset) !== 0x04034b50) throw new Error("Invalid ZIP entry");
    const localNameLength = content.readUInt16LE(localOffset + 26);
    const localExtraLength = content.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = content.subarray(dataStart, dataStart + compressedSize);
    const data = method === 0 ? Buffer.from(compressed) : method === 8 ? inflateRawSync(compressed, { maxOutputLength: 30 * 1024 * 1024 }) : null;
    if (!data) continue;
    totalBytes += data.byteLength;
    if (totalBytes > 30 * 1024 * 1024 || entries.size >= 250) throw new Error("ZIP expands beyond the safe import limit");
    entries.set(name, data);
  }
  return entries;
}

function xlsxText(content: Buffer) {
  const entries = zipEntries(content);
  const textRuns = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1])).join("");
  const sharedXml = entries.get("xl/sharedStrings.xml")?.toString("utf8") ?? "";
  const shared = [...sharedXml.matchAll(/<si\b[\s\S]*?<\/si>/g)].map((match) => textRuns(match[0]));
  const sheets = [...entries.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const rows: string[] = [];
  for (const sheet of sheets) {
    const xml = entries.get(sheet)?.toString("utf8") ?? "";
    for (const row of xml.matchAll(/<row\b[\s\S]*?<\/row>/g)) {
      const cells: string[] = [];
      for (const cell of row[0].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const reference = cell[1].match(/\br="([A-Z]+)\d+"/i)?.[1]?.toUpperCase() ?? "A";
        let column = 0;
        for (const char of reference) column = column * 26 + char.charCodeAt(0) - 64;
        const kind = cell[1].match(/\bt="([^"]+)"/)?.[1];
        const value = cell[2].match(/<v>([\s\S]*?)<\/v>/)?.[1];
        const text = kind === "s" && value !== undefined
          ? shared[Number(value)] ?? ""
          : kind === "inlineStr" ? textRuns(cell[2].match(/<is>([\s\S]*?)<\/is>/)?.[1] ?? "")
            : value === undefined ? "" : decodeXml(value);
        cells[column - 1] = text;
      }
      const line = cells.map((cell) => cell ?? "").join("\t").trimEnd();
      if (line) rows.push(line);
    }
  }
  return rows.join("\n");
}

function pptxText(content: Buffer) {
  const entries = zipEntries(content);
  return [...entries.entries()]
    .filter(([name]) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([name, bytes]) => `Slide ${name.match(/slide(\d+)/)?.[1] ?? ""}: ${[...bytes.toString("utf8").matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((match) => decodeXml(match[1])).join(" ")}`)
    .join("\n");
}

/** OpenDocument (LibreOffice) text, sheets and slides keep their content in content.xml. */
function odfText(content: Buffer) {
  const xml = zipEntries(content).get("content.xml")?.toString("utf8") ?? "";
  let slide = 0;
  return decodeXml(xml
    .replace(/<draw:page\b[^>]*>/g, () => `\nSlide ${++slide}: `)
    .replace(/<text:tab\/>/g, "\t")
    .replace(/<text:line-break\/>/g, "\n")
    .replace(/<text:s(?: text:c="(\d+)")?\/>/g, (_match, count?: string) => " ".repeat(Number(count ?? 1)))
    .replace(/<\/table:table-cell>/g, "\t")
    .replace(/<\/(?:text:p|text:h|table:table-row|text:list-item)>/g, "\n")
    .replace(/<[^>]+>/g, ""))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const READABLE = /[\u0009\u000a\u000d\u0020-\u007e\u00a0-\u024f\u0600-\u06ff\u0750-\u077f\u2000-\u206f\ufb50-\ufdff\ufe70-\ufeff]/;

/**
 * Old binary Office files (.doc, .xls, .ppt, Outlook .msg) have no free parser here, but they store
 * their text as UTF-16 runs, Arabic included. Those runs are recovered; layout and tables are lost.
 */
export function binaryText(content: Buffer) {
  const keep = (run: string) => {
    const text = run.replace(/\r/g, "\n").replace(/[ \t]+/g, " ").trim();
    const arabic = (text.match(/[\u0600-\u06ff]/g) ?? []).length;
    const words = text.match(/[A-Za-z]{2,}/g) ?? [];
    return arabic >= 2 || words.length >= 3 ? text : "";
  };
  let best: string[] = [];
  for (const start of [0, 1]) {
    const runs: string[] = [];
    let current = "";
    for (let index = start; index + 1 < content.length; index += 2) {
      const char = String.fromCharCode(content.readUInt16LE(index));
      if (READABLE.test(char)) {
        current += char;
        continue;
      }
      if (current.length >= 4) runs.push(keep(current));
      current = "";
    }
    if (current.length >= 4) runs.push(keep(current));
    const kept = runs.filter(Boolean);
    if (kept.join("").length > best.join("").length) best = kept;
  }
  // Pre-2000 English files store single-byte text instead.
  if (best.join("").length < 40) {
    best = (content.toString("latin1").match(/[\x20-\x7e\r\n\t]{12,}/g) ?? []).map(keep).filter(Boolean);
  }
  const lines: string[] = [];
  for (const line of best) if (line !== lines.at(-1)) lines.push(line);
  return lines.join("\n").slice(0, 400_000);
}

function decodeTransfer(body: string, encoding: string, charset: string) {
  const bytes = /base64/i.test(encoding)
    ? Buffer.from(body.replace(/\s+/g, ""), "base64")
    : /quoted-printable/i.test(encoding)
      ? Buffer.from(body.replace(/=\r?\n/g, "").replace(/=([\da-f]{2})/gi, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16))), "latin1")
      : Buffer.from(body, "latin1");
  try {
    return new TextDecoder(charset || "utf-8").decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
}

/** A saved e-mail (.eml): the main headers, then every text part, HTML parts turned into plain text. */
function emlText(raw: string) {
  const [head, ...rest] = raw.split(/\r?\n\r?\n/);
  const header = (name: string) => head.replace(/\r?\n[ \t]+/g, " ").match(new RegExp(`^${name}:\\s*(.*)$`, "im"))?.[1] ?? "";
  const decodeWords = (value: string) => value.replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_match, charset: string, kind: string, text: string) =>
    decodeTransfer(kind.toUpperCase() === "B" ? text : text.replace(/_/g, " "), kind.toUpperCase() === "B" ? "base64" : "quoted-printable", charset));
  const parts: string[] = [];
  const walk = (headers: string, body: string) => {
    const type = headers.match(/content-type:\s*([^;\s]+)/i)?.[1]?.toLowerCase() ?? "text/plain";
    const boundary = headers.match(/boundary="?([^";\r\n]+)"?/i)?.[1];
    if (type.startsWith("multipart/") && boundary) {
      for (const section of body.split(`--${boundary}`).slice(1)) {
        if (section.startsWith("--")) break;
        const [partHead, ...partBody] = section.replace(/^\r?\n/, "").split(/\r?\n\r?\n/);
        walk(partHead, partBody.join("\n\n"));
      }
      return;
    }
    if (!type.startsWith("text/")) return;
    const encoding = headers.match(/content-transfer-encoding:\s*([^\s;]+)/i)?.[1] ?? "";
    const charset = headers.match(/charset="?([^";\s]+)"?/i)?.[1] ?? "utf-8";
    const text = decodeTransfer(body, encoding, charset);
    parts.push(type === "text/html" ? htmlToText(text).text : text);
  };
  walk(head, rest.join("\n\n"));
  const plain = parts.find((part) => part.trim()) ?? "";
  return [
    `From: ${decodeWords(header("From"))}`, `To: ${decodeWords(header("To"))}`, `Date: ${header("Date")}`, `Subject: ${decodeWords(header("Subject"))}`,
    "", plain,
  ].join("\n").trim();
}

/** RTF keeps Arabic as \\uN escapes or code-page bytes (\\'xx); both are decoded. */
function rtfText(raw: string) {
  const codePage = raw.match(/\\ansicpg(\d+)/)?.[1] ?? "1252";
  let decoder: TextDecoder;
  try {
    decoder = new TextDecoder(`windows-${codePage}`);
  } catch {
    decoder = new TextDecoder("windows-1252");
  }
  return raw
    .replace(/\{\\\*[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, "")
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, "")
    .replace(/\\u(-?\d+)\??/g, (_match, code: string) => String.fromCharCode((Number(code) + 65536) % 65536))
    .replace(/(?:\\'[\da-f]{2})+/gi, (run) => decoder.decode(Buffer.from(run.split("\\'").slice(1).map((hex) => Number.parseInt(hex, 16)))))
    .replace(/\\(?:par|line)[d]?\b ?/g, "\n")
    .replace(/\\tab\b ?/g, "\t")
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function looksLikeText(content: Buffer) {
  const sample = content.subarray(0, Math.min(content.length, 16_384));
  if (sample.includes(0)) return false;
  const decoded = sample.toString("utf8");
  const replacements = [...decoded].filter((char) => char === "�").length;
  const controls = [...decoded].filter((char) => char < " " && char !== "\n" && char !== "\r" && char !== "\t").length;
  return decoded.length > 0 && replacements / decoded.length < 0.02 && controls / decoded.length < 0.02;
}

/** Scanned court papers and photos have no text layer, so Claude reads them page by page. */
async function transcribe(content: Buffer, mimeType: string) {
  const compatible = await compatibleProvider();
  const supportedImage = ["image/jpeg", "image/png", "image/webp", "image/gif"].includes(mimeType);
  if (compatible?.provider.vision && supportedImage) {
    const { text } = await chatCompletion(compatible, [{
      role: "user",
      content: [
        { type: "text", text: "Transcribe the document exactly. Preserve its original language, Arabic reading order, line breaks, columns, names and digits. Never reverse characters. Do not summarize, correct, infer or add text. Mark unreadable fragments as [unclear]. Return only the transcription." },
        { type: "image_url", image_url: { url: `data:${mimeType};base64,${content.toString("base64")}` } },
      ],
    }]);
    return [text];
  }
  if (mimeType !== "application/pdf" && !supportedImage) throw new Error(`OCR does not support this image format: ${mimeType}`);

  // Scanned PDFs use Claude's document input even when the configured provider cannot read PDFs.
  const client = await claudeClient();
  // Long documents need streaming: the SDK refuses a non-streaming request this large.
  const message = await client.messages.stream({
    model: CLAUDE_MODEL,
    max_tokens: 32000,
    output_config: {
      effort: "low",
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["pages"],
          properties: { pages: { type: "array", items: { type: "string" } } },
        },
      },
    },
    messages: [{
      role: "user",
      content: [
        mimeType === "application/pdf"
          ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: content.toString("base64") } }
          : { type: "image", source: { type: "base64", media_type: mimeType as "image/png", data: content.toString("base64") } },
        { type: "text", text: "Transcribe every page exactly in its original language. Return one pages item per page in the original order, including an empty item for blank pages. Preserve Arabic reading order, columns, line breaks, names and digits; never reverse characters. Do not summarize, correct, infer or add text. Mark unreadable fragments as [unclear]. Return only the requested JSON." },
      ],
    }],
  }).finalMessage();
  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") throw new Error(`Transcription stopped: ${message.stop_reason}`);
  const text = message.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
  return scannedPages.parse(JSON.parse(text)).pages;
}

const PRESENTATION_FORMS = /[ﭐ-﷿ﹰ-﻿]/g;

/** Many PDFs store Arabic as shaped glyphs in visual order, which search cannot match. */
export function hasVisualArabic(pages: string[]) {
  const text = pages.join("");
  const shaped = text.match(PRESENTATION_FORMS)?.length ?? 0;
  const arabic = text.match(/[؀-ۿ]/g)?.length ?? 0;
  return shaped > (shaped + arabic) * 0.1;
}

/** allowAi is false until the office opts in, so nothing leaves the server by default. */
export async function extractPages(content: Buffer, mimeType: string, allowAi = false, fileName = "", archiveDepth = 0): Promise<ExtractedPage[]> {
  const extension = extensionOf(fileName);
  const effectiveMime = MIME_BY_EXTENSION[extension] || (!mimeType || mimeType === "application/octet-stream" ? "application/octet-stream" : mimeType);
  if ((extension === "zip" || effectiveMime === "application/zip") && archiveDepth < 2) {
    const entries = [...zipEntries(content).entries()].filter(([name]) => !name.startsWith("__MACOSX/"));
    const pages: ExtractedPage[] = [];
    for (const [name, bytes] of entries.slice(0, 200)) {
      const extracted = await extractPages(bytes, mimeForName(name), allowAi, name, archiveDepth + 1).catch(() => []);
      for (const page of extracted) pages.push(toPage(`[File: ${name} | page ${page.page}]\n${page.text}`, pages.length));
      if (pages.length >= 300) break;
    }
    return pages;
  }
  if (extension === "xlsx" || effectiveMime === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") {
    const text = xlsxText(content);
    return text ? [toPage(text, 0)] : [];
  }
  if (extension === "pptx" || effectiveMime === "application/vnd.openxmlformats-officedocument.presentationml.presentation") {
    const text = pptxText(content);
    return text ? text.split(/\n(?=Slide )/).map(toPage) : [];
  }
  if (["odt", "ods", "odp"].includes(extension) || effectiveMime.startsWith("application/vnd.oasis.opendocument.")) {
    const text = odfText(content);
    return text ? text.split(/\n(?=Slide \d+: )/).map(toPage).filter((page) => page.text) : [];
  }
  if (LEGACY_OFFICE.has(extension) || ["application/msword", "application/vnd.ms-excel", "application/vnd.ms-powerpoint", "application/vnd.ms-outlook"].includes(effectiveMime)) {
    const text = binaryText(content);
    return text ? [toPage(`[Text recovered from an old binary Office file: tables and layout are lost, and stray fragments may appear]\n${text}`, 0)] : [];
  }
  if (extension === "eml" || effectiveMime === "message/rfc822") {
    const text = emlText(content.toString("latin1"));
    return text ? [toPage(text, 0)] : [];
  }
  if (extension === "docx" || effectiveMime.endsWith("wordprocessingml.document")) {
    // Word has no fixed pages, so sections stand in for them and citations stay stable.
    const { value } = await mammoth.extractRawText({ buffer: content });
    const sections: string[] = [];
    let current = "";
    for (const paragraph of value.split(/\n+/)) {
      if (current.length + paragraph.length > WORD_SECTION_CHARS && current) {
        sections.push(current);
        current = "";
      }
      current += `${paragraph}\n`;
    }
    if (current.trim()) sections.push(current);
    return sections.map(toPage);
  }
  const textExtensions = new Set(["txt", "csv", "tsv", "json", "xml", "html", "htm", "md", "markdown", "log", "yaml", "yml", "rtf", "ics", "vcf", "srt", "vtt", "ini", "sql", "tex", "toml"]);
  const isTextFile = effectiveMime.startsWith("text/") || ["application/json", "application/xml", "application/rtf"].includes(effectiveMime) || textExtensions.has(extension);
  if (effectiveMime.startsWith("image/")) return allowAi ? (await transcribe(content, effectiveMime)).map(toPage) : [];
  if (extension === "pdf" || effectiveMime === "application/pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(content));
    const { text } = await extractText(pdf, { mergePages: false });
    const hasTextLayer = text.some((page) => page.trim().length > 20);
    const isVisual = hasTextLayer && hasVisualArabic(text);
    if (hasTextLayer && !isVisual) return text.map(toPage);
    if (!allowAi) return [];
    return (await transcribe(content, "application/pdf")).map(toPage);
  }
  if (isTextFile || looksLikeText(content)) {
    let text = content.toString("utf8").replace(/^\uFEFF/, "");
    if (extension === "rtf" || effectiveMime.endsWith("/rtf") || text.startsWith("{\\rtf")) text = rtfText(text);
    else if (["html", "htm"].includes(extension) || effectiveMime === "text/html") text = htmlToText(text).text;
    return text.split("\f").map(toPage).filter((page) => page.text);
  }
  if (content.subarray(0, 2).toString("latin1") === "\xff\xfe") return [toPage(content.subarray(2).toString("utf16le"), 0)].filter((page) => page.text);
  // An unfamiliar binary file: keep it, and recover any readable text runs it carries.
  const recovered = binaryText(content);
  return recovered.length >= 200 ? [toPage(`[Text recovered from an unrecognised binary file; it may be incomplete]\n${recovered}`, 0)] : [];
}
