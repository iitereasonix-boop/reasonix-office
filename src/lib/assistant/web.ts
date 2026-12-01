import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// Web research for the general assistant when the AI provider has no search of its own
// (Claude searches on Anthropic's side). Each engine is an official API and needs its key:
// Serper and Google Programmable Search return Google results; Brave and Tavily are alternatives.

export type WebResult = { title: string; url: string; snippet: string };

const TIMEOUT_MS = 15_000;
const MAX_PAGE_BYTES = 4_000_000;
export const MAX_PAGE_CHARS = 40_000;
const USER_AGENT = "LegalResearchAssistant/1.0";

export class WebError extends Error {}

const clean = (value: string) => value.replace(/\s+/g, " ").trim();

function decodeEntities(text: string) {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
    if (code[0] === "#") {
      const value = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(value) && value > 0 && value < 0x110000 ? String.fromCodePoint(value) : entity;
    }
    return named[code.toLowerCase()] ?? entity;
  });
}

export function htmlToText(html: string) {
  const title = clean(decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""));
  const body = html
    .replace(/<(script|style|noscript|svg|template|iframe|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/blockquote)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const text = decodeEntities(body).split("\n").map(clean).filter(Boolean).join("\n");
  return { title, text };
}

const envKey = (name: string) => process.env[name]?.trim() || "";

async function getJson(url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new WebError(`Search provider returned ${response.status}`);
  return response.json();
}

async function serper(query: string): Promise<WebResult[]> {
  const body = await getJson("https://google.serper.dev/search", {
    method: "POST",
    headers: { "X-API-KEY": envKey("SERPER_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ q: query, gl: "jo", hl: "ar", num: 10 }),
  }) as { organic?: { title: string; link: string; snippet?: string }[] };
  return (body.organic ?? []).map((row) => ({ title: row.title, url: row.link, snippet: row.snippet ?? "" }));
}

async function googleCse(query: string): Promise<WebResult[]> {
  const params = new URLSearchParams({ key: envKey("GOOGLE_CSE_KEY"), cx: envKey("GOOGLE_CSE_ID"), q: query, num: "10", hl: "ar", gl: "jo" });
  const body = await getJson(`https://www.googleapis.com/customsearch/v1?${params}`) as { items?: { title: string; link: string; snippet?: string }[] };
  return (body.items ?? []).map((row) => ({ title: row.title, url: row.link, snippet: row.snippet ?? "" }));
}

async function brave(query: string): Promise<WebResult[]> {
  const params = new URLSearchParams({ q: query, count: "10", country: "JO", search_lang: "ar" });
  const body = await getJson(`https://api.search.brave.com/res/v1/web/search?${params}`, {
    headers: { "X-Subscription-Token": envKey("BRAVE_SEARCH_API_KEY"), Accept: "application/json" },
  }) as { web?: { results?: { title: string; url: string; description?: string }[] } };
  return (body.web?.results ?? []).map((row) => ({ title: row.title, url: row.url, snippet: htmlToText(row.description ?? "").text }));
}

async function tavily(query: string): Promise<WebResult[]> {
  const body = await getJson("https://api.tavily.com/search", {
    method: "POST",
    headers: { Authorization: `Bearer ${envKey("TAVILY_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, max_results: 10, search_depth: "advanced" }),
  }) as { results?: { title: string; url: string; content?: string }[] };
  return (body.results ?? []).map((row) => ({ title: row.title, url: row.url, snippet: row.content ?? "" }));
}

const engines = [
  { name: "Google (Serper)", ready: () => Boolean(envKey("SERPER_API_KEY")), run: serper },
  { name: "Google", ready: () => Boolean(envKey("GOOGLE_CSE_KEY") && envKey("GOOGLE_CSE_ID")), run: googleCse },
  { name: "Brave", ready: () => Boolean(envKey("BRAVE_SEARCH_API_KEY")), run: brave },
  { name: "Tavily", ready: () => Boolean(envKey("TAVILY_API_KEY")), run: tavily },
];

/** Social media and file-sharing copies are never legal sources; the official text is elsewhere. */
const NOT_SOURCES = /(^|\.)(instagram|facebook|fb|tiktok|twitter|x|youtube|youtu|pinterest|snapchat|linkedin|threads|telegram|t|scribd|slideshare|pdfcoffee|studocu)\.(com|net|be|me|org)$/i;
const hostname = (url: string) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
};

export const webSearchConfigured = () => engines.some((engine) => engine.ready());

/** Tries each configured engine in order, so one outage or used-up quota does not stop the research. */
export async function searchWeb(query: string) {
  let lastError: unknown;
  for (const engine of engines.filter((item) => item.ready())) {
    try {
      const results = await engine.run(query);
      const legal = results.filter((result) => !NOT_SOURCES.test(hostname(result.url)));
      if (legal.length) return { engine: engine.name, results: legal };
    } catch (error) {
      lastError = error;
      console.error(`Web search via ${engine.name} failed`, error);
    }
  }
  if (lastError) throw new WebError("تعذر البحث في الويب الآن. حاول مرة أخرى بعد قليل.");
  if (!webSearchConfigured()) throw new WebError("البحث في الويب غير مفعّل: أضف مفتاح محرك بحث (SERPER_API_KEY أو GOOGLE_CSE_KEY مع GOOGLE_CSE_ID أو BRAVE_SEARCH_API_KEY أو TAVILY_API_KEY)، أو استخدم مفتاح Anthropic.");
  return { engine: "none", results: [] as WebResult[] };
}

function isPrivateAddress(address: string) {
  if (isIP(address) === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith("::ffff:")) return isPrivateAddress(lower.slice(7));
    return lower === "::" || lower === "::1" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower);
  }
  const [a, b] = address.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/** The model chooses the address, so it must never reach the server's own network. */
async function assertPublicUrl(url: URL) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new WebError("يمكن فتح روابط http وhttps فقط.");
  if (url.username || url.password) throw new WebError("لا يمكن فتح رابط يحتوي على بيانات دخول.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^localhost$|\.local$|\.internal$/i.test(host)) throw new WebError("هذا الرابط غير متاح.");
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length) throw new WebError("تعذر الوصول إلى هذا الموقع.");
  if (addresses.some(({ address }) => isPrivateAddress(address))) throw new WebError("هذا الرابط غير متاح.");
}

async function readBody(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_PAGE_BYTES) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/** Fetches a public page or PDF and returns its readable text. */
export async function readWebPage(address: string) {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw new WebError("الرابط غير صالح.");
  }
  let response: Response | undefined;
  for (let hop = 0; hop < 5; hop += 1) {
    await assertPublicUrl(url);
    response = await fetch(url, {
      redirect: "manual",
      headers: { "User-Agent": USER_AGENT, "Accept-Language": "ar,en;q=0.8", Accept: "text/html,application/xhtml+xml,application/pdf,text/plain;q=0.9,*/*;q=0.5" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch(() => undefined);
    if (!response) throw new WebError("تعذر الوصول إلى هذا الموقع.");
    const next = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    if (!next) break;
    url = new URL(next, url);
    response = undefined;
  }
  if (!response) throw new WebError("الموقع حوّل الرابط مرات كثيرة.");
  if (!response.ok) throw new WebError(`الموقع ردّ بالخطأ ${response.status}.`);

  const type = response.headers.get("content-type")?.toLowerCase() ?? "";
  const bytes = await readBody(response);
  let title = "";
  let text: string;
  if (type.includes("pdf") || url.pathname.toLowerCase().endsWith(".pdf")) {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text: pages } = await extractText(pdf, { mergePages: false });
    text = pages.map((page, index) => `[صفحة ${index + 1}]\n${page}`).join("\n\n");
  } else if (type.includes("html") || type.includes("xml") || !type) {
    const charset = type.match(/charset=([\w-]+)/)?.[1] ?? "utf-8";
    let html: string;
    try {
      html = new TextDecoder(charset).decode(bytes);
    } catch {
      html = new TextDecoder().decode(bytes);
    }
    ({ title, text } = htmlToText(html));
  } else if (type.startsWith("text/") || type.includes("json")) {
    text = new TextDecoder().decode(bytes);
  } else {
    throw new WebError("نوع هذا الملف غير مدعوم للقراءة.");
  }
  const truncated = text.length > MAX_PAGE_CHARS;
  return { url: url.toString(), title: title || url.hostname, text: text.slice(0, MAX_PAGE_CHARS), truncated };
}
