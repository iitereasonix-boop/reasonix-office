// Pure rules behind the office workflows. No database access here, so every rule is unit-tested.
import { nameSimilarity } from "@/lib/matching";
import { normalizeArabic } from "@/lib/text";

// ── Hearing clashes ─────────────────────────────────────────────────────────

/** Two hearings this close together at different courts cannot both be attended by one lawyer. */
export const CLASH_WINDOW_MINUTES = 180;

export type Attendance = {
  hearingId: string;
  caseId: string;
  caseNumber: string;
  startsAt: Date;
  attendeeId: string;
  /** Where the hearing sits; see courtPlace. */
  place: string;
  placeLabel: string;
};

/** The court a hearing sits in: the ministry's court name when entered, otherwise level and city. */
export function courtPlace(item: { mojCourt?: string | null; court?: string | null; courtCity?: string | null }) {
  const label = item.mojCourt?.trim() || [item.court, item.courtCity].filter(Boolean).join(" ");
  return { place: normalizeArabic(label || "غير محدد"), label: label || "غير محدد" };
}

export type Clash = { attendeeId: string; first: Attendance; second: Attendance; minutesApart: number };

/** Every pair of hearings one person must attend at two different courts within the window. */
export function findClashes(attendances: Attendance[], windowMinutes = CLASH_WINDOW_MINUTES): Clash[] {
  const byPerson = new Map<string, Attendance[]>();
  for (const item of attendances) byPerson.set(item.attendeeId, [...(byPerson.get(item.attendeeId) ?? []), item]);
  const clashes: Clash[] = [];
  for (const [attendeeId, items] of byPerson) {
    const sorted = [...items].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    for (let i = 0; i < sorted.length; i += 1) {
      for (let j = i + 1; j < sorted.length; j += 1) {
        const minutesApart = Math.round((sorted[j].startsAt.getTime() - sorted[i].startsAt.getTime()) / 60_000);
        if (minutesApart > windowMinutes) break;
        if (sorted[i].place !== sorted[j].place && sorted[i].hearingId !== sorted[j].hearingId) {
          clashes.push({ attendeeId, first: sorted[i], second: sorted[j], minutesApart });
        }
      }
    }
  }
  return clashes;
}

// ── Duplicate parties ───────────────────────────────────────────────────────

// JavaScript's \b only knows Latin letters, so the words are matched between spaces instead.
const COMPANY_WORDS = /(?<=^|\s)(?:ال)?(?:شركه|موسسه|مجموعه|ذمم|مع?م|ذات|مسؤوليه|محدوده|مساهمه|عامه|خاصه|للتجاره|التجاريه|ltd|llc|co|inc|company)(?=\s|$)/gu;

/** A party's name without legal-form words and punctuation, for spotting the same company typed twice. */
export function partyKey(name: string) {
  const plain = normalizeArabic(name).replace(/(?<=^|\s)([ذم])\s?\.\s?([مع])\s?\.\s?م\.?/g, "$1$2م").replace(/[.,،()"'«»\-_/]/g, " ").replace(/\s+/g, " ").trim();
  // Applied twice because adjacent legal words share the space between them.
  return plain.replace(COMPANY_WORDS, " ").replace(COMPANY_WORDS, " ").replace(/\s+/g, " ").trim();
}

export type PartyRecord = { id: string; name: string; phone?: string | null; aliases?: string[] };
export type DuplicatePair = { a: PartyRecord; b: PartyRecord; score: number; reason: string };

/** Pairs of records that are probably the same party: same phone, or near-identical names. */
export function findDuplicates(records: PartyRecord[], threshold = 0.9): DuplicatePair[] {
  const pairs: DuplicatePair[] = [];
  const digits = (phone?: string | null) => (phone ?? "").replace(/\D/g, "").replace(/^(00962|962|0)/, "");
  for (let i = 0; i < records.length; i += 1) {
    for (let j = i + 1; j < records.length; j += 1) {
      const a = records[i];
      const b = records[j];
      const phoneA = digits(a.phone);
      if (phoneA.length >= 7 && phoneA === digits(b.phone)) {
        pairs.push({ a, b, score: 1, reason: "نفس رقم الهاتف" });
        continue;
      }
      const namesA = [a.name, ...(a.aliases ?? [])];
      const namesB = [b.name, ...(b.aliases ?? [])];
      let best = 0;
      for (const left of namesA) {
        for (const right of namesB) {
          const keyLeft = partyKey(left);
          const keyRight = partyKey(right);
          if (keyLeft && keyLeft === keyRight) best = 1;
          else if (keyLeft && keyRight) best = Math.max(best, nameSimilarity(keyLeft, keyRight));
        }
      }
      if (best >= threshold) pairs.push({ a, b, score: Math.round(best * 100) / 100, reason: best === 1 ? "الاسم نفسه بعد حذف صيغة الشركة" : "اسمان متقاربان جداً" });
    }
  }
  return pairs.sort((x, y) => y.score - x.score);
}

/** The aliases the kept record carries after a merge: every other name, once. */
export function mergedAliases(keep: PartyRecord, merged: PartyRecord) {
  const seen = new Set([partyKey(keep.name)]);
  const result: string[] = [];
  for (const name of [...(keep.aliases ?? []), merged.name, ...(merged.aliases ?? [])]) {
    const key = partyKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(name.trim());
  }
  return result;
}

// ── Redaction ───────────────────────────────────────────────────────────────

export type RedactionKind = "nationalId" | "account" | "phone" | "address" | "custom";
export const REDACTION_LABELS: Record<RedactionKind, string> = {
  nationalId: "أرقام وطنية", account: "أرقام حسابات وIBAN", phone: "أرقام هواتف", address: "عناوين", custom: "نصوص حددها المحامي",
};
export type Finding = { kind: RedactionKind; value: string };

const toLatinDigits = (value: string) => value.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
const ADDRESS = /(?:العنوان|عنوانه|عنوانها|يقيم في|المقيم في|سكان|شارع|حي)\s*[:：]?\s*([^\n.،]{4,80})/g;

/** Suggests the sensitive values in a text. The lawyer confirms or adds to them before anything is hidden. */
export function detectSensitive(text: string): Finding[] {
  const found = new Map<string, Finding>();
  const add = (kind: RedactionKind, value: string) => {
    const clean = value.trim();
    if (clean.length >= 4 && !found.has(clean)) found.set(clean, { kind, value: clean });
  };
  for (const match of text.matchAll(/\bJO\d{2}[A-Z]{4}[\dA-Z ]{14,30}\b/gi)) add("account", match[0]);
  for (const match of text.matchAll(/(?:(?:ال)?حساب(?:ه|ها)?|IBAN|آيبان|ايبان)\s*(?:رقم|No\.?)?\s*[:：]?\s*([\d٠-٩][\d٠-٩ -]{5,30}[\d٠-٩])/gi)) add("account", match[1]);
  for (const match of text.matchAll(/(?<![\d٠-٩])[\d٠-٩]{10}(?![\d٠-٩])/g)) {
    const digits = toLatinDigits(match[0]);
    if (/^(19|20)\d{8}$/.test(digits) || /^9\d{9}$/.test(digits)) add("nationalId", match[0]);
    else if (/^07\d{8}$/.test(digits)) add("phone", match[0]);
  }
  for (const match of text.matchAll(/(?:\+|00)?962[\s-]?7[\d\s-]{8,11}/g)) add("phone", match[0]);
  for (const match of text.matchAll(ADDRESS)) add("address", match[1]);
  return [...found.values()];
}

/** Hides every occurrence of the chosen values, digits matched however they were written. */
export function applyRedaction(text: string, values: string[]) {
  let result = text;
  let count = 0;
  const sorted = [...new Set(values.map((value) => value.trim()).filter((value) => value.length >= 2))].sort((a, b) => b.length - a.length);
  for (const value of sorted) {
    const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\d|[٠-٩]/g, (digit) => {
      const latin = toLatinDigits(digit);
      return `[${latin}${"٠١٢٣٤٥٦٧٨٩"[Number(latin)]}]`;
    }).replace(/\s+/g, "\\s*");
    result = result.replace(new RegExp(escaped, "gi"), (match) => {
      count += 1;
      return "█".repeat(Math.min(Math.max(match.length, 4), 24));
    });
  }
  return { text: result, count };
}

// ── Law revisions ───────────────────────────────────────────────────────────

export type ArticleChange = { number: string; kind: "added" | "removed" | "changed"; before: string | null; after: string | null };

const articleKey = (number: string) => normalizeArabic(number).replace(/^الماده\s*/, "").replace(/\s+/g, "");
const sameText = (a: string, b: string) => normalizeArabic(a).replace(/\s+/g, "") === normalizeArabic(b).replace(/\s+/g, "");

/** Compares two versions of a law article by article. */
export function diffArticles(before: { number: string; text: string }[], after: { number: string; text: string }[]): ArticleChange[] {
  const old = new Map(before.map((article) => [articleKey(article.number), article]));
  const fresh = new Map(after.map((article) => [articleKey(article.number), article]));
  const changes: ArticleChange[] = [];
  for (const [key, article] of fresh) {
    const previous = old.get(key);
    if (!previous) changes.push({ number: article.number, kind: "added", before: null, after: article.text });
    else if (!sameText(previous.text, article.text)) changes.push({ number: article.number, kind: "changed", before: previous.text, after: article.text });
  }
  for (const [key, article] of old) if (!fresh.has(key)) changes.push({ number: article.number, kind: "removed", before: article.text, after: null });
  return changes;
}

/** Marks the words that changed between two texts, for a side-by-side view. */
export function wordDiff(before: string, after: string) {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  if (a.length * b.length > 400_000) return { before: [{ text: before, changed: true }], after: [{ text: after, changed: true }] };
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const left: { text: string; changed: boolean }[] = [];
  const right: { text: string; changed: boolean }[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { left.push({ text: a[i], changed: false }); right.push({ text: b[j], changed: false }); i += 1; j += 1; }
    else if (table[i + 1][j] >= table[i][j + 1]) { left.push({ text: a[i], changed: true }); i += 1; }
    else { right.push({ text: b[j], changed: true }); j += 1; }
  }
  while (i < a.length) left.push({ text: a[i++], changed: true });
  while (j < b.length) right.push({ text: b[j++], changed: true });
  return { before: left, after: right };
}

// ── Profitability ───────────────────────────────────────────────────────────

export type CaseMoney = { minutes: number; estimatedMinutes: number | null; collected: number; expenses: number; billedExpenses: number };

/** Fees actually collected per hour worked, after the case's own costs, and how far the work ran over its estimate. */
export function profitability(item: CaseMoney) {
  const hours = item.minutes / 60;
  // Expenses billed to the client come back inside payments, so only the unbilled part is the office's cost.
  const net = item.collected - (item.expenses - item.billedExpenses);
  return {
    hours: Math.round(hours * 10) / 10,
    net: Math.round(net * 100) / 100,
    perHour: hours > 0 ? Math.round((net / hours) * 100) / 100 : null,
    overrunPercent: item.estimatedMinutes ? Math.round(((item.minutes - item.estimatedMinutes) / item.estimatedMinutes) * 100) : null,
    overEstimate: item.estimatedMinutes ? item.minutes > item.estimatedMinutes : false,
  };
}

// ── Workload ────────────────────────────────────────────────────────────────

/** Default effort when nothing more precise is recorded. */
export const EFFORT = { hearingMinutes: 120, taskMinutes: 60, filingMinutes: 90, deadlineMinutes: 120 };
/** Working minutes a full-time lawyer has in two weeks (10 days × 6 focused hours). */
export const CAPACITY_MINUTES = 10 * 6 * 60;

export type LoadInput = { hearings: number; tasks: { estimatedMinutes: number | null }[]; filings: number; deadlines: number };

export function workload(input: LoadInput) {
  const minutes = input.hearings * EFFORT.hearingMinutes
    + input.tasks.reduce((sum, task) => sum + (task.estimatedMinutes ?? EFFORT.taskMinutes), 0)
    + input.filings * EFFORT.filingMinutes
    + input.deadlines * EFFORT.deadlineMinutes;
  const percent = Math.round((minutes / CAPACITY_MINUTES) * 100);
  return { minutes, percent, level: percent >= 90 ? "high" : percent >= 60 ? "medium" : "low" } as const;
}

// ── Reports ─────────────────────────────────────────────────────────────────

/** The month a report covers, as [start, end) in Amman time; month is "YYYY-MM". */
export function monthRange(month: string) {
  const [year, index] = month.split("-").map(Number);
  if (!year || !index || index < 1 || index > 12) throw new Error("صيغة الشهر غير صحيحة.");
  const start = new Date(`${month}-01T00:00:00+03:00`);
  const next = index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, "0")}`;
  return { start, end: new Date(`${next}-01T00:00:00+03:00`) };
}

export const ARABIC_MONTHS = ["كانون الثاني", "شباط", "آذار", "نيسان", "أيار", "حزيران", "تموز", "آب", "أيلول", "تشرين الأول", "تشرين الثاني", "كانون الأول"];
export const monthLabel = (month: string) => `${ARABIC_MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;

// ── Money claims ────────────────────────────────────────────────────────────

export type ClaimInput = { principal: number; startsOn: Date; annualRate: number; entries: { kind: "PAYMENT" | "FEE"; on: Date; amount: number; description?: string | null }[] };
export type ClaimLine = {
  on: string; description: string; days: number; interest: number; charge: number; payment: number;
  toFees: number; toInterest: number; toPrincipal: number; principal: number; interestDue: number; feesDue: number; balance: number;
};

const round3 = (value: number) => Math.round(value * 1000) / 1000;
const dayDiff = (from: Date, to: Date) => Math.max(0, Math.round((to.getTime() - from.getTime()) / 86_400_000));

/**
 * Simple interest on the unpaid principal, day by day (actual/365). A payment settles fees first,
 * then accrued interest, then principal. Interest never accrues on interest or on fees.
 */
export function claimStatement(input: ClaimInput, asOf: Date) {
  let principal = input.principal;
  let interestDue = 0;
  let feesDue = 0;
  let last = input.startsOn;
  const lines: ClaimLine[] = [];
  const snapshot = (on: Date, description: string, days: number, interest: number, charge: number, payment: number, split: [number, number, number]) => lines.push({
    on: on.toISOString(), description, days, interest: round3(interest), charge: round3(charge), payment: round3(payment),
    toFees: round3(split[0]), toInterest: round3(split[1]), toPrincipal: round3(split[2]),
    principal: round3(principal), interestDue: round3(interestDue), feesDue: round3(feesDue), balance: round3(principal + interestDue + feesDue),
  });
  snapshot(input.startsOn, "أصل الدين", 0, 0, input.principal, 0, [0, 0, 0]);
  const events = [...input.entries].filter((entry) => entry.on <= asOf).sort((a, b) => a.on.getTime() - b.on.getTime());
  const accrue = (to: Date) => {
    const days = dayDiff(last, to);
    const interest = principal * (input.annualRate / 100) * (days / 365);
    interestDue += interest;
    last = to > last ? to : last;
    return { days, interest };
  };
  let overpaid = 0;
  for (const event of events) {
    const { days, interest } = accrue(event.on);
    if (event.kind === "FEE") {
      feesDue += event.amount;
      snapshot(event.on, event.description || "رسوم ومصاريف", days, interest, event.amount, 0, [0, 0, 0]);
      continue;
    }
    let left = event.amount;
    const toFees = Math.min(left, feesDue); feesDue -= toFees; left -= toFees;
    const toInterest = Math.min(left, interestDue); interestDue -= toInterest; left -= toInterest;
    const toPrincipal = Math.min(left, principal); principal -= toPrincipal; left -= toPrincipal;
    overpaid += left;
    snapshot(event.on, event.description || "دفعة", days, interest, 0, event.amount, [toFees, toInterest, toPrincipal]);
  }
  const { days, interest } = accrue(asOf);
  snapshot(asOf, "الرصيد بتاريخ الكشف", days, interest, 0, 0, [0, 0, 0]);
  return {
    lines,
    totals: {
      principal: round3(principal), interest: round3(interestDue), fees: round3(feesDue), total: round3(principal + interestDue + feesDue),
      paid: round3(events.filter((event) => event.kind === "PAYMENT").reduce((sum, event) => sum + event.amount, 0)), overpaid: round3(overpaid),
    },
  };
}

// ── Original versus signed scan ─────────────────────────────────────────────

export type Paged = { page: number; text: string }[];
export type ScanDifference = {
  kind: "amount" | "date" | "clause-changed" | "clause-missing" | "clause-added";
  original: string | null; scan: string | null; originalPage: number | null; scanPage: number | null;
};

const numbersIn = (text: string) => (toLatinDigits(text).match(/\d{1,3}(?:[,٬]\d{3})+(?:\.\d+)?|\d+\.\d+|\d{3,}/g) ?? []).map((value) => value.replace(/[,٬]/g, ""));
const datesIn = (text: string) => (toLatinDigits(text).match(/\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b/g) ?? []).map((value) => value.split(/[/.-]/).map(Number).join("-"));
const clauseKey = (text: string) => normalizeArabic(toLatinDigits(text)).replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();

function clausesOf(pages: Paged) {
  return pages.flatMap(({ page, text }) => text.split(/\n+|(?<=[.؛!?])\s+/).map((clause) => clause.trim()).filter((clause) => clauseKey(clause).length >= 12).map((clause) => ({ page, text: clause, key: clauseKey(clause) })));
}

function similarity(a: string, b: string) {
  const left = new Set(a.split(" "));
  const right = new Set(b.split(" "));
  let shared = 0;
  for (const word of left) if (right.has(word)) shared += 1;
  return shared / Math.max(left.size, right.size, 1);
}

/** Where a signed scan departs from the original: amounts, dates and clauses, each with the scan page. */
export function compareScan(original: Paged, scan: Paged): ScanDifference[] {
  const differences: ScanDifference[] = [];
  const pageOf = (pages: Paged, find: (text: string) => boolean) => pages.find((page) => find(page.text))?.page ?? null;
  for (const [kind, extract] of [["amount", numbersIn], ["date", datesIn]] as const) {
    const before = original.flatMap((page) => extract(page.text));
    const after = scan.flatMap((page) => extract(page.text));
    const remaining = [...after];
    for (const value of before) {
      const index = remaining.indexOf(value);
      if (index >= 0) remaining.splice(index, 1);
      else differences.push({ kind, original: value, scan: null, originalPage: pageOf(original, (text) => extract(text).includes(value)), scanPage: null });
    }
    for (const value of remaining) differences.push({ kind, original: null, scan: value, originalPage: null, scanPage: pageOf(scan, (text) => extract(text).includes(value)) });
  }
  const scanClauses = clausesOf(scan);
  const used = new Set<number>();
  for (const clause of clausesOf(original)) {
    let best = -1;
    let score = 0;
    scanClauses.forEach((candidate, index) => {
      if (used.has(index)) return;
      const value = candidate.key === clause.key ? 1 : similarity(clause.key, candidate.key);
      if (value > score) { score = value; best = index; }
    });
    if (best >= 0 && score >= 0.5) {
      used.add(best);
      if (score < 0.97) differences.push({ kind: "clause-changed", original: clause.text, scan: scanClauses[best].text, originalPage: clause.page, scanPage: scanClauses[best].page });
    } else differences.push({ kind: "clause-missing", original: clause.text, scan: null, originalPage: clause.page, scanPage: null });
  }
  scanClauses.forEach((clause, index) => {
    if (!used.has(index)) differences.push({ kind: "clause-added", original: null, scan: clause.text, originalPage: null, scanPage: clause.page });
  });
  return differences;
}

// ── Court notices ───────────────────────────────────────────────────────────

const MONTH_WORDS: [RegExp, number][] = [
  [/كانون\s*الثاني|يناير/, 1], [/شباط|فبراير/, 2], [/آذار|اذار|مارس/, 3], [/نيسان|ابريل|أبريل/, 4], [/أيار|ايار|مايو/, 5], [/حزيران|يونيو/, 6],
  [/تموز|يوليو/, 7], [/آب|اب|أغسطس|اغسطس/, 8], [/أيلول|ايلول|سبتمبر/, 9], [/تشرين\s*الأول|تشرين\s*الاول|أكتوبر|اكتوبر/, 10], [/تشرين\s*الثاني|نوفمبر/, 11], [/كانون\s*الأول|كانون\s*الاول|ديسمبر/, 12],
];
const MONTH_PATTERN = "كانون\\s*الثاني|كانون\\s*الأول|كانون\\s*الاول|تشرين\\s*الثاني|تشرين\\s*الأول|تشرين\\s*الاول|شباط|آذار|اذار|نيسان|أيار|ايار|حزيران|تموز|آب|أيلول|ايلول|يناير|فبراير|مارس|ابريل|أبريل|مايو|يونيو|يوليو|أغسطس|اغسطس|سبتمبر|أكتوبر|اكتوبر|نوفمبر|ديسمبر";

export type NoticeDate = { iso: string; text: string };

/** Case references, dates (with the hearing time when stated) and status words found in a court notice. */
export function parseCourtNotice(raw: string) {
  const text = toLatinDigits(raw);
  // Case numbers are written number/year (1234/2026) or year/number (2026/1234); dates have two slashes and are excluded.
  const references = [...new Set([...text.matchAll(/(?<![\d/])(\d{1,6})\s*\/\s*(\d{1,6})(?![\d/])/g)]
    .filter((match) => YEAR.test(match[1]) || YEAR.test(match[2]))
    .map((match) => `${match[1]}/${match[2]}`))];
  const time = text.match(/(?:الساعة|الساعه|ساعة)\s*(\d{1,2})(?:[:.](\d{2}))?/);
  const hour = time ? Number(time[1]) + (Number(time[1]) < 7 ? 12 : 0) : 9;
  const minute = time?.[2] ? Number(time[2]) : 0;
  const stamp = (year: number, month: number, day: number) => {
    if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) return null;
    const pad = (value: number) => String(value).padStart(2, "0");
    return new Date(`${year}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:00+03:00`).toISOString();
  };
  const dates: NoticeDate[] = [];
  for (const match of text.matchAll(/(?<![\d/])(\d{1,2})[/.-](\d{1,2})[/.-]((?:19|20)\d{2})(?![\d/])/g)) {
    const iso = stamp(Number(match[3]), Number(match[2]), Number(match[1]));
    if (iso) dates.push({ iso, text: match[0] });
  }
  for (const match of text.matchAll(new RegExp(`(\\d{1,2})\\s*(?:من\\s*)?(?:شهر\\s*)?(${MONTH_PATTERN})\\s*(?:\\(\\d{1,2}\\)\\s*)?(?:سنة|لسنة|عام)?\\s*((?:19|20)\\d{2})`, "g"))) {
    const month = MONTH_WORDS.find(([pattern]) => pattern.test(match[2]))?.[1];
    const iso = month ? stamp(Number(match[3]), month, Number(match[1])) : null;
    if (iso) dates.push({ iso, text: match[0] });
  }
  const statusRules: [RegExp, string][] = [
    [/(?:^|\s)(?:صدر|اصدرت|أصدرت)?\s*(?:ال)?حكم(?:\s|$|:)/, "صدر حكم"], [/(?:^|\s)(?:ال)?شطب/, "شُطبت الدعوى"], [/(?:^|\s)(?:ال)?[إا]سقاط/, "أُسقطت الدعوى"],
    [/(?:^|\s)(?:ال)?تأ?جيل|(?:^|\s)ت[أا]جلت|(?:^|\s)(?:ال)?مؤجل/, "أُجلت الجلسة"], [/(?:^|\s)رد\s+الدعوى/, "رُدّت الدعوى"],
  ];
  const statusWords = statusRules.filter(([pattern]) => pattern.test(text)).map(([, label]) => label);
  return { references, dates, statusWords: [...new Set(statusWords)] };
}

/** A case reference written as number/year, in the forms the office stores. */
const YEAR = /^(?:19|20)\d{2}$/;

/** A case reference as [number, year] whichever order it was written in, so 124/2026 and 2026/124 compare equal. */
function referenceKey(value: string) {
  const parts = toLatinDigits(value).replace(/\s+/g, "").split("/");
  if (parts.length !== 2 || !parts.every((part) => /^\d+$/.test(part))) return null;
  const [a, b] = parts.map((part) => String(Number(part)));
  return YEAR.test(b) || !YEAR.test(a) ? `${a}/${b}` : `${b}/${a}`;
}

export const referenceMatches = (reference: string, item: { caseNumber: string; mojNumber?: string | null; mojYear?: number | null }) => {
  const wanted = referenceKey(reference);
  if (!wanted) return false;
  return referenceKey(item.caseNumber) === wanted || (item.mojNumber && item.mojYear ? referenceKey(`${item.mojNumber}/${item.mojYear}`) === wanted : false);
};

// ── Before filing ───────────────────────────────────────────────────────────

export type CheckDoc = { id: string; title: string; pages: Paged };
export type FilingNote = { severity: "error" | "warning"; message: string; docId: string; page: number; otherDocId?: string; otherPage?: number };

const EXHIBIT = /(?:المبرز|مبرز|المبرزات|البينة|بينة)\s*(?:رقم|ر\.)?\s*[(\[]?\s*(\d{1,3})\s*[)\]]?/g;
const amountsOf = (text: string) => (toLatinDigits(text).match(/\d{1,3}(?:[,٬]\d{3})+(?:\.\d+)?|\d{3,}(?:\.\d+)?/g) ?? []).map((value) => Number(value.replace(/[,٬]/g, "")));
const unreadable = (text: string) => {
  const clean = text.replace(/\[unclear\]/gi, "").trim();
  const letters = (clean.match(/[\p{L}]/gu) ?? []).length;
  return letters < 15 || (text.match(/\[unclear\]/gi) ?? []).length >= 4;
};

/** Checks a final pleading against its attachments before it is filed. */
export function preFilingCheck(main: CheckDoc, attachments: CheckDoc[]): FilingNote[] {
  const notes: FilingNote[] = [];
  const mainText = (page: number) => toLatinDigits(main.pages.find((item) => item.page === page)?.text ?? "");

  // Exhibits referred to in the pleading against the attachments uploaded with it.
  const referenced = new Map<number, number>();
  for (const { page, text } of main.pages) for (const match of toLatinDigits(text).matchAll(EXHIBIT)) {
    const number = Number(match[1]);
    if (!referenced.has(number)) referenced.set(number, page);
  }
  const numbered = new Map<number, CheckDoc>();
  attachments.forEach((doc, index) => {
    const own = toLatinDigits(doc.title).match(/(\d{1,3})/);
    numbered.set(own ? Number(own[1]) : index + 1, doc);
  });
  for (const [number, page] of [...referenced].sort((a, b) => a[0] - b[0])) {
    if (!numbered.has(number)) {
      notes.push({ severity: "error", message: `اللائحة تحيل إلى المبرز رقم ${number}، والمرفقات المرفوعة فيها ${attachments.length} ${attachments.length === 1 ? "مبرز" : "مبرزات"} فقط.`, docId: main.id, page });
    }
  }

  // The case number on the cover against the numbers inside.
  const refsOn = (text: string) => parseCourtNotice(text).references;
  const cover = refsOn(mainText(main.pages[0]?.page ?? 1));
  const coverKeys = new Set(cover.map(referenceKey));
  if (cover.length) {
    for (const { page, text } of main.pages.slice(1)) {
      const plain = toLatinDigits(text);
      for (const ref of refsOn(plain).filter((item) => !coverKeys.has(referenceKey(item)))) {
        const at = plain.indexOf(ref);
        if (/الدعوى|القضية|القضيه|الدعوي/.test(plain.slice(Math.max(0, at - 40), at))) {
          notes.push({ severity: "error", message: `رقم الدعوى على الغلاف (${cover.join("، ")}) مختلف عن الرقم المذكور داخل اللائحة (${ref}).`, docId: main.id, page, otherDocId: main.id, otherPage: main.pages[0].page });
        }
      }
    }
  }

  // The amount claimed against the total of an attached statement of account.
  const requestsPage = [...main.pages].reverse().find(({ text }) => /الطلبات|نطلب|ونلتمس|يلتمس/.test(text));
  const statement = attachments.find((doc) => /كشف|حساب|مطالبة|مطالبه/.test(doc.title) || doc.pages.some(({ text }) => /كشف\s*حساب/.test(text)));
  if (requestsPage && statement) {
    const requestText = toLatinDigits(requestsPage.text);
    const from = Math.max(0, requestText.search(/الطلبات|نطلب|ونلتمس|يلتمس/));
    const claimed = amountsOf(requestText.slice(from)).filter((value) => value >= 100 && !(value >= 1900 && value <= 2100));
    const totalPage = [...statement.pages].reverse().find(({ text }) => /المجموع|الإجمالي|الاجمالي|الرصيد|المستحق/.test(text)) ?? statement.pages.at(-1);
    if (totalPage && claimed.length) {
      const totalText = toLatinDigits(totalPage.text);
      const at = totalText.search(/المجموع|الإجمالي|الاجمالي|الرصيد|المستحق/);
      const total = amountsOf(at >= 0 ? totalText.slice(at, at + 160) : totalText).filter((value) => value >= 100).at(0);
      if (total !== undefined && !claimed.some((value) => Math.abs(value - total) < 0.01)) {
        notes.push({ severity: "error", message: `المبلغ في الطلبات (${claimed[0].toLocaleString("en-US")}) مختلف عن إجمالي ${statement.title} (${total.toLocaleString("en-US")}).`, docId: main.id, page: requestsPage.page, otherDocId: statement.id, otherPage: totalPage.page });
      }
    }
  }

  // Scanned pages that cannot be read.
  for (const doc of attachments) {
    if (!doc.pages.length) notes.push({ severity: "warning", message: `«${doc.title}» بلا نص مقروء: تأكد من وضوح المسح.`, docId: doc.id, page: 1 });
    for (const { page, text } of doc.pages) {
      if (unreadable(text)) notes.push({ severity: "warning", message: `صفحة ${page} من «${doc.title}» غير مقروءة بالنسخة الممسوحة.`, docId: doc.id, page });
    }
  }
  return notes;
}

// ── Service of process ──────────────────────────────────────────────────────

/** A party needs follow-up when not yet served and the last attempt failed, or is a week old with no answer. */
export function serviceState(party: { servedAt: Date | null; attempts: { result: string; attemptedAt: Date }[] }, now = Date.now()) {
  if (party.servedAt) return "served" as const;
  const last = party.attempts.at(-1);
  if (!last) return "not-started" as const;
  if (last.result === "PENDING" && now - last.attemptedAt.getTime() < 7 * 86_400_000) return "waiting" as const;
  return "follow-up" as const;
}
