import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { inflateRawSync } from "node:zlib";
import { z } from "zod";
import { CLAUDE_MODEL, claudeClient, compatibleProvider } from "@/lib/assistant/client";
import { chatCompletion } from "@/lib/assistant/providers";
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
  zip: "application/zip", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
};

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
  const supportedImage = ["image/jpeg", "image/png", "image/webp"].includes(mimeType);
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
  const textExtensions = new Set(["txt", "csv", "tsv", "json", "xml", "html", "htm", "md", "markdown", "log", "yaml", "yml", "rtf"]);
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
    let text = content.toString("utf8");
    if (extension === "rtf") {
      text = text.replace(/\\'[\da-f]{2}/gi, " ").replace(/\\par[d]?\b/g, "\n").replace(/\\[a-z]+-?\d* ?/gi, " ").replace(/[{}]/g, "");
    }
    return text.split("\f").map(toPage).filter((page) => page.text);
  }
  // Store unfamiliar binary files even when no safe text extractor exists.
  return [];
}
