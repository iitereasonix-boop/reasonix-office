// The office sections a senior lawyer can close for each employee. Shared by the server and the browser.

export type Section = {
  key: string;
  label: string;
  /** App pages the section owns. */
  pages: string[];
  /** API paths the section owns. */
  apis: string[];
  /** When false, reads stay open because other pages list these records in their forms; changes are still refused. */
  blockReads: boolean;
};

export const SECTIONS: Section[] = [
  { key: "clients", label: "العملاء", pages: ["/app/clients"], apis: ["/api/clients"], blockReads: false },
  { key: "cases", label: "القضايا", pages: ["/app/cases"], apis: ["/api/cases"], blockReads: false },
  { key: "hearings", label: "الجلسات", pages: ["/app/hearings"], apis: ["/api/hearings"], blockReads: false },
  { key: "judgments", label: "الأحكام", pages: ["/app/judgments"], apis: ["/api/judgments"], blockReads: false },
  { key: "tasks", label: "المهام", pages: ["/app/tasks"], apis: ["/api/tasks"], blockReads: false },
  { key: "documents", label: "المستندات والمسودات", pages: ["/app/documents"], apis: ["/api/documents", "/api/drafts", "/api/templates"], blockReads: true },
  { key: "whatsapp", label: "واتساب ورسائل العملاء", pages: ["/app/whatsapp"], apis: ["/api/whatsapp", "/api/messages"], blockReads: true },
  { key: "reports", label: "التقارير والتحليلات", pages: ["/app/reports"], apis: ["/api/reports"], blockReads: true },
  { key: "assistant", label: "مساعد المكتب", pages: ["/app/assistant"], apis: [], blockReads: true },
  { key: "general-assistant", label: "المساعد العام", pages: ["/app/general-assistant"], apis: [], blockReads: true },
  { key: "library", label: "المكتبة القانونية", pages: ["/app/library"], apis: ["/api/library"], blockReads: true },
  { key: "consultations", label: "طلبات الاستشارة", pages: ["/app/consultations"], apis: ["/api/consultations"], blockReads: true },
  { key: "intake", label: "توزيع الملفات", pages: ["/app/intake"], apis: ["/api/intake"], blockReads: true },
  { key: "billing", label: "الأتعاب والفواتير", pages: ["/app/billing"], apis: ["/api/invoices", "/api/expenses", "/api/time"], blockReads: true },
  { key: "excel", label: "تصدير ملفات إكسل", pages: [], apis: ["/api/cases/export"], blockReads: true },
  { key: "originals", label: "عهدة المستندات الأصلية", pages: ["/app/originals"], apis: ["/api/originals"], blockReads: true },
  { key: "filings", label: "الإيداعات والتقديمات", pages: ["/app/filings"], apis: ["/api/filings"], blockReads: true },
  { key: "service", label: "التبليغات", pages: ["/app/service"], apis: ["/api/service"], blockReads: true },
  { key: "approvals", label: "موافقات الموكلين", pages: [], apis: ["/api/approvals"], blockReads: true },
  { key: "court-changes", label: "تحديثات المحكمة", pages: ["/app/court-changes"], apis: ["/api/court-changes"], blockReads: true },
  { key: "claims", label: "المطالبات المالية", pages: [], apis: ["/api/claims"], blockReads: true },
  { key: "expiries", label: "انتهاء صلاحية الوثائق", pages: ["/app/expiries"], apis: ["/api/expiries"], blockReads: true },
  { key: "correspondents", label: "المحامون المراسلون", pages: ["/app/correspondents"], apis: ["/api/correspondents"], blockReads: true },
  { key: "estate", label: "التركات", pages: [], apis: ["/api/estate"], blockReads: true },
  { key: "groups", label: "الملفات الجماعية", pages: ["/app/groups"], apis: ["/api/groups"], blockReads: true },
  { key: "client-reports", label: "تقارير الشركات الشهرية", pages: ["/app/client-reports"], apis: ["/api/client-reports"], blockReads: true },
  { key: "document-tools", label: "حجب البيانات وفحص المستندات", pages: [], apis: ["/api/documents/redact", "/api/documents/check"], blockReads: true },
  { key: "email", label: "البريد الإلكتروني", pages: ["/app/mail"], apis: ["/api/email"], blockReads: true },
  { key: "court-mode", label: "وضع المحكمة دون اتصال", pages: [], apis: ["/api/court"], blockReads: true },
];

export const SECTION_KEYS = SECTIONS.map((section) => section.key);

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The closed section that owns this page, if any. */
export function deniedPage(denied: readonly string[], pathname: string) {
  return SECTIONS.find((section) => denied.includes(section.key) && section.pages.some((page) => under(pathname, page)));
}

/** The closed section that owns this API call, if any. */
export function deniedApi(denied: readonly string[], pathname: string, method: string) {
  return SECTIONS.find((section) => denied.includes(section.key)
    && (section.blockReads || !["GET", "HEAD"].includes(method))
    && section.apis.some((api) => under(pathname, api)));
}
