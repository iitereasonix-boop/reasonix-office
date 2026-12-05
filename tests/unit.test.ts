import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { ungroundedClaims, verifyCitations } from "../src/lib/assistant/agent";
import { unverifiedFacts } from "../src/lib/assistant/facts";
import { candidateProviders, chooseModel, providerById, stripProviderMarkup } from "../src/lib/assistant/providers";
import { maskId, seal, unseal } from "../src/lib/crypto";
import { ammanDayKey, ammanDayStart, insideQuietWindow, nextSendTime } from "../src/lib/dates";
import { mojCaseNumber, proposeDeadline, ruleApplies, type Closure } from "../src/lib/deadlines";
import { buildCalendar } from "../src/lib/ics";
import { hearingDate, verifyExtraction } from "../src/lib/intake";
import { splitArticles } from "../src/lib/legal";
import { composeEmail, officeSignatureLines, signatureLines } from "../src/lib/signature";
import {
  applyRedaction, claimStatement, compareScan, detectSensitive, diffArticles, findClashes, findDuplicates, mergedAliases, parseCourtNotice, partyKey,
  preFilingCheck, profitability, referenceMatches, serviceState, workload,
} from "../src/lib/workflows";
import { htmlToText, readWebPage } from "../src/lib/assistant/web";
import { findConflicts, matchClient, nameSimilarity } from "../src/lib/matching";
import { normalizeArabic, searchTerms, whatsappNumber } from "../src/lib/text";
import { digitsOnly, fillTemplate, isStopRequest, validSignature } from "../src/lib/whatsapp";
import { detectOfficePhotoMimeType } from "../src/lib/office-photo";
import { officialArticleText } from "../src/lib/legal";
import { buildWorkbook, CASE_COLUMNS } from "../src/lib/cases-excel";
import { binaryText, extractPages } from "../src/lib/documents";
import { deniedApi, deniedPage } from "../src/lib/permissions";
import JSZip from "jszip";

const rule = { id: "r1", name: "قاعدة اختبار", days: 30, base: "NOTIFICATION" as const, legalBasis: "سند اختبار" };
const decided = new Date("2026-10-01T06:00:00Z");
const notified = new Date("2026-10-11T06:00:00Z");

test("deadline counts from the notification date and explains the rule", () => {
  const result = proposeDeadline(rule, decided, notified);
  assert.equal(ammanDayKey(result!.deadline), "2026-11-10");
  assert.match(result!.snapshot.explanation, /30 يوماً من تاريخ التبليغ/);
  assert.match(result!.snapshot.explanation, /سند اختبار/);
});

test("deadline counts from the decision date when the rule says so", () => {
  const result = proposeDeadline({ ...rule, base: "DECISION" }, decided, notified);
  assert.equal(ammanDayKey(result!.deadline), "2026-10-31");
});

test("a notification-based rule refuses to guess without the date", () => {
  assert.equal(proposeDeadline(rule, decided, null), null);
});

test("a deadline crossing a month and year stays exact", () => {
  const result = proposeDeadline({ ...rule, days: 60, base: "DECISION" }, new Date("2026-12-15T06:00:00Z"));
  assert.equal(ammanDayKey(result!.deadline), "2027-02-13");
});

const eid: Closure = { name: "عيد اختبار", from: "2026-11-10", to: "2026-11-12", kind: "HOLIDAY" };
const vacation: Closure = { name: "عطلة قضائية", from: "2026-10-20", to: "2026-10-29", kind: "JUDICIAL_VACATION" };

test("holidays change nothing unless the rule says so", () => {
  const result = proposeDeadline(rule, decided, notified, [eid, vacation]);
  assert.equal(ammanDayKey(result!.deadline), "2026-11-10");
});

test("a last day on a holiday moves to the next working day", () => {
  // 30 days from 2026-10-11 is Tuesday 2026-11-10; the holiday runs to Thursday, then Friday and Saturday are the weekend.
  const result = proposeDeadline({ ...rule, rollForward: true }, decided, notified, [eid]);
  assert.equal(ammanDayKey(result!.deadline), "2026-11-15");
  assert.match(result!.snapshot.explanation, /نُقل آخر يوم من 2026\/11\/10 إلى 2026\/11\/15/);
  assert.match(result!.snapshot.explanation, /عيد اختبار/);
});

test("a last day on a Friday moves past the weekend", () => {
  const result = proposeDeadline({ ...rule, days: 33, rollForward: true }, decided, notified);
  assert.equal(ammanDayKey(result!.deadline), "2026-11-15");
});

test("the count pauses during the judicial vacation when the rule says so", () => {
  const result = proposeDeadline({ ...rule, pauseInVacation: true }, decided, notified, [vacation]);
  assert.equal(ammanDayKey(result!.deadline), "2026-11-20");
  assert.match(result!.snapshot.explanation, /وقف العدّ 10 يوماً/);
});

test("pausing and moving combine", () => {
  const result = proposeDeadline({ ...rule, pauseInVacation: true, rollForward: true, days: 31 }, decided, notified, [vacation]);
  assert.equal(ammanDayKey(result!.deadline), "2026-11-22");
});

test("the Ministry of Justice case number reads number/year", () => {
  assert.equal(mojCaseNumber("343", 2021), "343/2021");
  assert.equal(mojCaseNumber("343", null), null);
});

test("rules apply only to their case type and court", () => {
  assert.equal(ruleApplies({ caseType: "CIVIL", court: null }, "CIVIL", "APPEAL"), true);
  assert.equal(ruleApplies({ caseType: "CIVIL", court: null }, "CRIMINAL", "APPEAL"), false);
  assert.equal(ruleApplies({ caseType: null, court: "APPEAL" }, "CIVIL", "CASSATION"), false);
});

test("Arabic spelling variants match", () => {
  assert.equal(normalizeArabic("أحمد عليّ"), normalizeArabic("احمد علي"));
  assert.equal(normalizeArabic("مؤسسة ليلى"), normalizeArabic("موسسه ليلي"));
  assert.ok(searchTerms("الشركة في عمّان").includes("شركه"));
});

test("office photo detection accepts only JPEG, PNG, and WebP signatures", () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xdb]);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const webp = new Uint8Array(12);
  webp.set([0x52, 0x49, 0x46, 0x46], 0);
  webp.set([0x57, 0x45, 0x42, 0x50], 8);

  assert.equal(detectOfficePhotoMimeType(jpeg), "image/jpeg");
  assert.equal(detectOfficePhotoMimeType(png), "image/png");
  assert.equal(detectOfficePhotoMimeType(webp), "image/webp");
  assert.equal(detectOfficePhotoMimeType(new Uint8Array([0x47, 0x49, 0x46])), null);
});

const clients = [
  { id: "1", name: "أحمد محمد علي" },
  { id: "2", name: "شركة النور للمقاولات" },
  { id: "3", name: "خالد يوسف" },
];

test("an exact name in different spelling is a confident match", () => {
  const match = matchClient("احمد محمد علي", clients);
  assert.equal(match.client?.id, "1");
  assert.equal(match.confident, true);
});

test("a partial name needs review and is not confident", () => {
  const match = matchClient("أحمد علي العمري", clients);
  assert.equal(match.confident, false);
});

test("two near-identical clients are never decided automatically", () => {
  const match = matchClient("محمد سالم", [{ id: "a", name: "محمد سالم" }, { id: "b", name: "محمد سالمي" }]);
  assert.equal(match.confident, false);
  assert.match(match.reason, /أكثر من عميل/);
});

test("an unknown name matches nobody", () => {
  const match = matchClient("سمير طه", clients);
  assert.equal(match.client, null);
  assert.equal(match.confident, false);
});

test("a missing name is not guessed", () => {
  assert.equal(matchClient(null, clients).client, null);
});

test("word order does not hide a match", () => {
  assert.ok(nameSimilarity("علي محمد أحمد", "أحمد محمد علي") > 0.95);
});

test("conflict check flags an opposing party who is a client", () => {
  const hits = findConflicts([{ name: "خالد يوسف", role: "opposing" }], clients, []);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].kind, "client");
});

test("conflict check flags a new client who was on the other side", () => {
  const hits = findConflicts([{ name: "شركة النور للمقاولات", role: "client" }], [], [{ id: "c", caseNumber: "2026/124", clientName: "أحمد", opposingParties: ["شركة النور للمقاولات"] }]);
  assert.equal(hits[0].caseNumber, "2026/124");
  assert.equal(hits[0].kind, "opposing");
});

test("conflict check stays quiet for unrelated names", () => {
  assert.equal(findConflicts([{ name: "سمير طه", role: "opposing" }], clients, []).length, 0);
});

const paper = "محكمة بداية عمان\nالقضية رقم 2026/300\nالمدعي: أحمد محمد علي\nالجلسة القادمة 2026-12-01";
const field = (value: string | null, quote: string | null) => ({ value, quote });

test("an extraction with a real quote is kept", () => {
  const result = verifyExtraction({ client_name: field("أحمد محمد علي", "المدعي: أحمد محمد علي"), case_number: field("2026/300", "القضية رقم 2026/300"), court: field(null, null), hearing_date: field(null, null) }, paper);
  assert.equal(result?.case_number.value, "2026/300");
  assert.equal(result?.court.value, null);
});

test("a value whose quote is not in the file is dropped", () => {
  const result = verifyExtraction({ client_name: field("سمير", "المدعي: سمير"), case_number: field("9999/1", "رقم 9999/1"), court: field(null, null), hearing_date: field(null, null) }, paper);
  assert.equal(result?.client_name.value, null);
  assert.equal(result?.case_number.value, null);
});

test("output that breaks the schema is rejected outright", () => {
  assert.equal(verifyExtraction({ client_name: "أحمد" }, paper), null);
  assert.equal(verifyExtraction({ client_name: field(null, null), case_number: field(null, null), court: field(null, null), hearing_date: field(null, null), extra: 1 }, paper), null);
});

test("hearing dates must be well formed", () => {
  assert.equal(hearingDate("next week"), null);
  assert.equal(hearingDate("2026-12-01")?.toISOString(), "2026-12-01T06:00:00.000Z");
});

test("citations not returned by a tool are removed", () => {
  const { text, cited } = verifyCitations("قرار [S1] واختلاق [S9]", [{ id: "S1", kind: "case", label: "ملف" }]);
  assert.equal(text, "قرار [S1] واختلاق");
  assert.equal(cited.length, 1);
});

test("invented dates, case numbers and articles are caught", () => {
  const facts = unverifiedFacts("جلسة 2026/11/18 والقضية 2026/999 وفق المادة 77", ['{"at":"2026/11/18"}', "2026/124"]);
  assert.deepEqual(facts, ["2026/999", "77"]);
});

test("article numbers are caught in every common spelling", () => {
  for (const text of ["المادة (97) من القانون", "المادة 97", "مادة رقم 97", "المادة ٩٧", "وفق المادة رقم (97)"]) {
    assert.deepEqual(unverifiedFacts(text, ["لا شيء"]), ["97"], text);
  }
  assert.deepEqual(unverifiedFacts("المادة (97)", ['{"article":"97"}']), []);
});

test("official article HTML is converted to searchable plain text", () => {
  assert.equal(officialArticleText("<p>المادة ١<br/>الحقوق&nbsp;والواجبات</p>"), "المادة ١\nالحقوق والواجبات");
  assert.equal(officialArticleText("<p>أ&amp;ب &#x627;</p>"), "أ&ب ا");
});

test("a date is known in either spelling the tools use", () => {
  assert.deepEqual(unverifiedFacts("الجلسة 2026/11/18", ['{"at":"18/11/2026, 09:30"}']), []);
  assert.deepEqual(unverifiedFacts("الجلسة 2026/11/18", ['{"at":"2026\\/11\\/18"}']), []);
  assert.deepEqual(unverifiedFacts("الجلسة 2026/11/19", ['{"at":"18/11/2026, 09:30"}']), ["2026/11/19"]);
});

test("law text splits on article headings", () => {
  const articles = splitArticles("مادة 1\nنص أول\nالمادة (٢)\nنص ثان");
  assert.deepEqual(articles.map((article) => article.number), ["1", "2"]);
  assert.match(articles[1].text, /نص ثان/);
});

test("quiet hours and rescheduling follow Amman time", () => {
  assert.equal(insideQuietWindow(8, 9, 20), false);
  assert.equal(insideQuietWindow(20, 9, 20), false);
  assert.equal(insideQuietWindow(9, 9, 20), true);
  const late = new Date("2026-11-02T20:00:00Z"); // 23:00 in Amman
  assert.equal(ammanDayKey(nextSendTime(late, 9, 20)), "2026-11-03");
  assert.equal(nextSendTime(late, 9, 20).toISOString(), "2026-11-03T06:00:00.000Z");
});

test("the Amman day does not depend on the server's zone", () => {
  assert.equal(ammanDayStart(new Date("2026-11-02T22:30:00Z")).toISOString(), "2026-11-02T21:00:00.000Z");
});

test("field encryption round-trips and leaves no plain text", () => {
  process.env.FIELD_ENCRYPTION_KEY = "test-key";
  const sealed = seal("9000000001");
  assert.ok(!sealed.includes("9000000001"));
  assert.notEqual(sealed, seal("9000000001"));
  assert.equal(unseal(sealed), "9000000001");
  assert.equal(unseal("legacy-plain"), "legacy-plain");
  assert.equal(maskId("9000000001"), "••••••0001");
});

test("a key goes only to the providers it could belong to", () => {
  const ids = (key: string) => candidateProviders(key).map((provider) => provider.id);
  assert.deepEqual(ids("cohere_abc"), ["cohere"]);
  assert.deepEqual(ids("sk-or-abc"), ["openrouter"]);
  assert.deepEqual(ids("sk-abc"), ["openai", "deepseek"]);
  assert.deepEqual(ids("gsk_abc"), ["groq"]);
  assert.deepEqual(ids("AIzaabc"), ["gemini"]);
  assert.deepEqual(ids("plainkey"), ["cohere", "mistral"]);
});

test("the best chat model is chosen, never an embedding model", () => {
  assert.equal(chooseModel(providerById("cohere")!, ["embed-v4", "command-r-plus-08-2024", "command-a-03-2025", "command-a-plus-05-2026"]), "command-a-plus-05-2026");
  assert.equal(chooseModel(providerById("gemini")!, ["models/gemini-2.5-flash", "models/text-embedding-004"]), "gemini-2.5-flash");
  assert.equal(chooseModel(providerById("openai")!, ["text-embedding-3", "whisper-1"]), null);
});

test("provider citation tags never reach the text", () => {
  assert.equal(stripProviderMarkup("القضية <co>2026/124</co: 0:[0]> و<co: 1>نص</co: 1>"), "القضية 2026/124 ونص");
});

test("WhatsApp numbers always carry the country code", () => {
  for (const phone of ["0791234567", "079 123 4567", "791234567", "+962791234567", "00962791234567", "962791234567"]) {
    assert.equal(whatsappNumber(phone), "962791234567", phone);
  }
  assert.equal(whatsappNumber("+966501234567"), "966501234567");
});

test("WhatsApp helpers", () => {
  assert.equal(fillTemplate("{{1}} / {{2}}", ["أ", "ب"]), "أ / ب");
  assert.equal(digitsOnly("+962 79-000"), "96279000");
  assert.equal(isStopRequest(" STOP "), true);
  assert.equal(isStopRequest("إلغاء"), true);
  assert.equal(isStopRequest("شكراً"), false);
});

test("webhook signatures are verified", () => {
  process.env.WHATSAPP_APP_SECRET = "secret";
  const good = `sha256=${createHmac("sha256", "secret").update("body").digest("hex")}`;
  assert.equal(validSignature("body", good), true);
  assert.equal(validSignature("tampered", good), false);
  assert.equal(validSignature("body", null), false);
});

test("ICS output is well formed and escapes text", () => {
  const ics = buildCalendar([{ id: "h1", start: new Date("2026-11-18T06:30:00Z"), title: "جلسة, اختبار" }], new Date("2026-11-01T00:00:00Z"));
  assert.match(ics, /DTSTART:20261118T063000Z/);
  assert.match(ics, /SUMMARY:جلسة\\, اختبار/);
  assert.ok(ics.startsWith("BEGIN:VCALENDAR") && ics.endsWith("END:VCALENDAR"));
});

test("hours are priced in fils without drift", async () => {
  const { timeValueCents, formatMinutes } = await import("../src/lib/billing");
  assert.equal(timeValueCents(100, 30), 5000);
  assert.equal(timeValueCents(20, 35.5), 1183);
  assert.equal(timeValueCents(0, 50), 0);
  assert.equal(formatMinutes(95), "1 س 35 د");
  assert.equal(formatMinutes(120), "2 س");
  assert.equal(formatMinutes(15), "15 د");
});

test("web pages become plain text without scripts", () => {
  const { title, text } = htmlToText("<html><head><title>قانون &amp; نظام</title><script>steal()</script></head><body><p>المادة&nbsp;1</p><div>نص &#1575;</div></body></html>");
  assert.equal(title, "قانون & نظام");
  assert.equal(text, "المادة 1\nنص ا");
});

test("the page reader never reaches the server's own network", async () => {
  for (const url of ["http://127.0.0.1:5432", "http://localhost/", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://10.0.0.5/", "http://192.168.1.1/", "file:///etc/passwd", "http://user:pass@example.com/"]) {
    await assert.rejects(readWebPage(url), Error, url);
  }
});

test("legal claims without a source read this turn are caught, translations are not", () => {
  const web = [{ id: "S1", kind: "web" as const, label: "قانون العمل", href: "https://example.org/law" }];
  const question = "ما شروط إنهاء عقد العامل دون إشعار؟";
  assert.deepEqual(ungroundedClaims("تنص المادة 28 من قانون العمل على حالات الفصل.", question, []), ["28"]);
  assert.deepEqual(ungroundedClaims("تنص المادة 28 من قانون العمل على حالات الفصل [S1].", question, web), []);
  const contract = "7. Governing Law. Article 12 applies.";
  assert.deepEqual(ungroundedClaims("7. القانون الحاكم. تطبق المادة 12.", contract, []), []);
});

test("citation markers written in Arabic are checked like any other", () => {
  const web = [{ id: "S1", kind: "web" as const, label: "page" }];
  assert.equal(verifyCitations("نص [س١] ونص [س7]", web).text, "نص [S1] ونص");
});

test("the cases Excel file opens as a right-to-left sheet with every column", async () => {
  const file = await buildWorkbook("القضايا", CASE_COLUMNS, [["مطالبة مالية", "2025/123", "أحمد علي", "شركة <النور> & أبناؤه", "مدني", "بداية - عمان", "2026/12/10 09:00", "القاضي سامي", "2026/12/01: تأجيل", "نشطة"]]);
  const zip = await JSZip.loadAsync(file);
  const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
  assert.match(sheet, /rightToLeft="1"/);
  assert.match(sheet, /&lt;النور&gt; &amp;/);
  const [page] = await extractPages(file, "", false, "cases.xlsx");
  assert.match(page.text, /رقم القضية/);
  assert.match(page.text, /القاضي سامي/);
  assert.equal(page.text.split("\n").length, 2);
});

test("old binary Word files give back their Arabic text", () => {
  const noise = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0xff, 0x13]);
  const content = Buffer.concat([noise, Buffer.from("لائحة دعوى مطالبة مالية أمام محكمة بداية عمان", "utf16le"), noise]);
  assert.match(binaryText(content), /لائحة دعوى مطالبة مالية/);
});

test("OpenDocument, e-mail and RTF files are read", async () => {
  const odt = new JSZip();
  odt.file("content.xml", '<office:document-content><office:body><office:text><text:p>بسم الله</text:p><text:p>وكالة<text:s/>عامة</text:p></office:text></office:body></office:document-content>');
  const [odtPage] = await extractPages(await odt.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }), "", false, "a.odt");
  assert.equal(odtPage.text, "بسم الله\nوكالة عامة");

  const body = Buffer.from("موعد الجلسة القادمة", "utf8").toString("base64");
  const eml = `From: =?UTF-8?B?${Buffer.from("المحكمة").toString("base64")}?= <c@court.jo>\r\nSubject: test\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${body}\r\n`;
  const [mail] = await extractPages(Buffer.from(eml, "latin1"), "", false, "m.eml");
  assert.match(mail.text, /From: المحكمة/);
  assert.match(mail.text, /موعد الجلسة القادمة/);

  const rtf = String.raw`{\rtf1\ansi\ansicpg1256{\fonttbl{\f0 Arial;}}\f0 \'e3\'cd\'df\'e3\'c9\par \u1593?\u1605?\u1575?\u1606?}`;
  const [rtfPage] = await extractPages(Buffer.from(rtf, "latin1"), "", false, "x.rtf");
  assert.match(rtfPage.text, /محكمة/);
  assert.match(rtfPage.text, /عمان/);
});

test("closed sections block their pages and API calls", () => {
  assert.equal(deniedPage(["billing"], "/app/billing")?.key, "billing");
  assert.equal(deniedPage(["billing"], "/app/cases"), undefined);
  assert.equal(deniedApi(["excel"], "/api/cases/export", "GET")?.key, "excel");
  assert.equal(deniedApi(["cases"], "/api/cases", "GET"), undefined);
  assert.equal(deniedApi(["cases"], "/api/cases", "POST")?.key, "cases");
  assert.equal(deniedApi(["reports"], "/api/reports/x", "GET")?.key, "reports");
  assert.equal(deniedApi([], "/api/reports", "GET"), undefined);
});

test("hearing clashes: same lawyer, different courts, close together", () => {
  const at = (hours: number) => new Date(Date.UTC(2026, 11, 7, 6 + hours));
  const base = { attendeeId: "u1", placeLabel: "" };
  const clashes = findClashes([
    { ...base, hearingId: "h1", caseId: "c1", caseNumber: "1", startsAt: at(0), place: "صلح عمان" },
    { ...base, hearingId: "h2", caseId: "c2", caseNumber: "2", startsAt: at(1), place: "بدايه اربد" },
    { ...base, hearingId: "h3", caseId: "c3", caseNumber: "3", startsAt: at(1), place: "صلح عمان", attendeeId: "u2" },
  ]);
  assert.equal(clashes.length, 1);
  assert.deepEqual([clashes[0].first.hearingId, clashes[0].second.hearingId], ["h1", "h2"]);
  assert.equal(findClashes([
    { ...base, hearingId: "a", caseId: "c", caseNumber: "1", startsAt: at(0), place: "صلح عمان" },
    { ...base, hearingId: "b", caseId: "d", caseNumber: "2", startsAt: at(1), place: "صلح عمان" },
  ]).length, 0, "two hearings in the same court are not a clash");
});

test("duplicate parties: company words and aliases", () => {
  assert.equal(partyKey("شركة النور للتجارة"), partyKey("النور للتجارة"));
  const pairs = findDuplicates([{ id: "a", name: "شركة النور للتجارة" }, { id: "b", name: "النور للتجارة" }, { id: "c", name: "محمد علي" }]);
  assert.equal(pairs.length, 1);
  // «شركة النور» is the same party key as «النور», so it is not kept twice.
  assert.deepEqual(mergedAliases({ id: "a", name: "النور", aliases: ["نور"] }, { id: "b", name: "شركة النور", aliases: ["نور", "Al Noor"] }), ["نور", "Al Noor"]);
});

test("redaction finds and removes national ids, accounts and phones in either digit form", () => {
  const text = "الرقم الوطني ٩٨٧١٠٢٣٤٥٦ وحسابه JO94CBJO0010000000000131000302 وهاتفه 0791234567";
  const kinds = detectSensitive(text).map((item) => item.kind);
  assert.ok(kinds.includes("nationalId"));
  assert.ok(kinds.includes("account"));
  assert.ok(kinds.includes("phone"));
  const { text: redacted, count } = applyRedaction(text, ["9871023456", "0791234567"]);
  assert.equal(count, 2);
  assert.ok(!redacted.includes("٩٨٧١٠٢٣٤٥٦") && !redacted.includes("0791234567"));
});

test("law revisions are compared article by article", () => {
  const changes = diffArticles([{ number: "1", text: "أ" }, { number: "2", text: "ب" }], [{ number: "1", text: "أ" }, { number: "2", text: "ج" }, { number: "3", text: "د" }]);
  assert.deepEqual(changes.map((item) => `${item.number}:${item.kind}`).sort(), ["2:changed", "3:added"]);
});

test("profitability and workload", () => {
  const money = profitability({ minutes: 600, estimatedMinutes: 300, collected: 1000, expenses: 100, billedExpenses: 100 });
  assert.equal(money.perHour, 100);
  assert.equal(money.overEstimate, true);
  assert.equal(money.overrunPercent, 100);
  assert.equal(workload({ hearings: 30, tasks: [], filings: 0, deadlines: 0 }).level, "high");
  assert.equal(workload({ hearings: 1, tasks: [{ estimatedMinutes: 30 }], filings: 0, deadlines: 0 }).level, "low");
});

test("claim statement: simple interest, payment to fees then interest then principal", () => {
  const result = claimStatement({
    principal: 1000, startsOn: new Date("2026-01-01T00:00:00Z"), annualRate: 36.5,
    entries: [{ kind: "FEE", on: new Date("2026-01-01T00:00:00Z"), amount: 50 }, { kind: "PAYMENT", on: new Date("2026-01-11T00:00:00Z"), amount: 100 }],
  }, new Date("2026-01-11T00:00:00Z"));
  // 10 days at 0.1% a day = 10 interest; the 100 settles 50 fees, 10 interest, 40 principal.
  assert.equal(result.totals.principal, 960);
  assert.equal(result.totals.interest, 0);
  assert.equal(result.totals.fees, 0);
  assert.equal(result.totals.total, 960);
});

test("scan comparison flags changed amounts", () => {
  const differences = compareScan([{ page: 1, text: "يدفع الطرف الثاني مبلغ 5,000 دينار بتاريخ 1/2/2026." }], [{ page: 1, text: "يدفع الطرف الثاني مبلغ 3,000 دينار بتاريخ 1/2/2026." }]);
  assert.ok(differences.some((item) => item.kind === "amount"));
});

test("court notices: case reference, new date and matching", () => {
  const notice = parseCourtNotice("محكمة صلح حقوق عمان، القضية رقم 1234/2026، تقرر تأجيل الجلسة إلى يوم 15/12/2026 الساعة 10:30");
  assert.deepEqual(notice.references, ["1234/2026"]);
  assert.equal(notice.dates.length, 1);
  assert.equal(new Date(notice.dates[0].iso).toISOString(), "2026-12-15T07:30:00.000Z");
  assert.ok(referenceMatches("1234/2026", { caseNumber: "X", mojNumber: "1234", mojYear: 2026 }));
  assert.ok(!referenceMatches("1234/2025", { caseNumber: "X", mojNumber: "1234", mojYear: 2026 }));
});

test("pre-filing check: missing exhibit, case number, amount and unreadable page", () => {
  const notes = preFilingCheck(
    { id: "m", title: "لائحة", pages: [{ page: 1, text: "لائحة دعوى في القضية رقم 100/2026" }, { page: 2, text: "القضية رقم 101/2026. نطالب بمبلغ 5000 دينار كما في المبرز رقم 1 والمبرز رقم 2" }] },
    [{ id: "a", title: "كشف حساب", pages: [{ page: 1, text: "كشف حساب المجموع 4500 دينار" }] }],
  );
  const text = notes.map((note) => note.message).join(" | ");
  assert.ok(notes.length >= 2, text);
  assert.ok(/مبرز|المبرز/.test(text), text);
  assert.ok(/100\/2026|101\/2026/.test(text), text);
  const blank = preFilingCheck({ id: "m", title: "لائحة", pages: [{ page: 1, text: "نص كاف لقراءة اللائحة بشكل كامل وواضح" }] }, [{ id: "s", title: "مسح", pages: [{ page: 1, text: "..." }] }]);
  assert.ok(blank.some((note) => note.docId === "s"));
});

test("service of process state", () => {
  const now = Date.parse("2026-12-05T00:00:00Z");
  assert.equal(serviceState({ servedAt: new Date(now), attempts: [] }, now), "served");
  assert.equal(serviceState({ servedAt: null, attempts: [] }, now), "not-started");
  assert.equal(serviceState({ servedAt: null, attempts: [{ result: "NOT_FOUND", attemptedAt: new Date(now) }] }, now), "follow-up");
});

test("court notices: year-first case numbers match too", () => {
  const notice = parseCourtNotice("القضية رقم 2026/124 تأجيل إلى 20/12/2026");
  assert.deepEqual(notice.references, ["2026/124"]);
  assert.ok(referenceMatches(notice.references[0], { caseNumber: "2026/124" }));
  assert.ok(referenceMatches("124/2026", { caseNumber: "2026/124" }));
  assert.ok(!referenceMatches("2026/125", { caseNumber: "2026/124" }));
});

test("pre-filing check treats 124/2026 and 2026/124 as the same case", () => {
  const notes = preFilingCheck({ id: "m", title: "x", pages: [{ page: 1, text: "لائحة دعوى في القضية رقم 2026/124 مقدمة من الموكل" }, { page: 2, text: "في القضية رقم 124/2026 نطلب الحكم، وفي الدعوى رقم 2026/130 كذلك" }] }, []);
  const numbers = notes.filter((note) => note.message.includes("الغلاف"));
  assert.equal(numbers.length, 1);
  assert.ok(numbers[0].message.includes("2026/130"));
});

test("email signatures: lines, placement at the end, and escaping", () => {
  const lines = signatureLines({ fullName: "سارة <b>", jobTitle: "محامية", phone: "0790000000", email: "sara@example.com", extra: "مكتب المحاماة\n\nعمّان" });
  assert.deepEqual(lines, ["سارة <b>", "محامية", "هاتف: 0790000000", "sara@example.com", "مكتب المحاماة", "عمّان"]);
  const mail = composeEmail("السلام عليكم\nالمرفق.", lines, true);
  assert.ok(mail.text.endsWith("-- \nسارة <b>\nمحامية\nهاتف: 0790000000\nsara@example.com\nمكتب المحاماة\nعمّان"));
  assert.ok(mail.html.includes("سارة &lt;b&gt;") && !mail.html.includes("<b>سارة <b>"));
  assert.ok(mail.html.includes("cid:office-logo@signature"));
  const bare = composeEmail("نص", [], false);
  assert.equal(bare.text, "نص");
  assert.ok(!bare.html.includes("<table"));
  assert.deepEqual(officeSignatureLines(" مكتب \n\n هاتف "), ["مكتب", "هاتف"]);
});

test("answers read aloud skip markdown, source markers and links, in short chunks", async () => {
  const { speakableText, speechChunks } = await import("../src/lib/voice");
  const text = speakableText("## الخلاصة\n**المادة 28** تجيز الفصل [S1].\n- راجع [النص](https://example.org/x) https://lob.gov.jo/y\n\n| أ | ب |");
  assert.ok(!/[\[\]#*|]|https?:/.test(text), text);
  assert.ok(text.includes("المادة 28 تجيز الفصل") && text.includes("راجع النص"), text);
  const chunks = speechChunks("جملة أولى طويلة. ".repeat(40), 120);
  assert.ok(chunks.length > 3 && chunks.every((chunk) => chunk.length <= 140));
});
