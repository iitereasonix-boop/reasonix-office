"use client";

import {
  Archive, BadgeCheck, Calculator, ClipboardCheck, Copy, Download, EyeOff, FileCheck2, FileSearch, Handshake, Landmark, Link2, Plus, Printer,
  ScrollText, Send, Stamp, Trash2, UserRoundCheck, Users,
} from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { useUser } from "@/components/AppShell";
import {
  approvalKinds, approvalStatuses, assetStatuses, assignmentStatuses, debtStatuses, filingKinds, filingStatuses, originalActions, originalKinds,
  originalStatuses, scanKinds, serviceMethods, serviceResults, serviceStates, todayInput,
} from "@/components/workflow-labels";
import { Confirm, copyText, Empty, formatDate, formatDateTime, FormModal, Loader, Modal, money, Pill, request, send, useData, type Field } from "@/components/ui";

type Doc = { id: string; title: string; pageCount: number; category: string };

const options = (labels: Record<string, string>): [string, string][] => Object.entries(labels);
const ErrorNote = ({ text }: { text: string }) => (text ? <div className="notice notice-error">{text}</div> : null);

/** Uploads a file into the case and returns the new document's id, for receipts and proofs. */
async function uploadToCase(caseId: string, file: File, title: string, category = "COURT_ORDER") {
  const form = new FormData();
  form.set("file", file);
  form.set("caseId", caseId);
  form.set("title", title);
  form.set("category", category);
  const body = await request<{ document: { id: string } }>("/api/documents", { method: "POST", body: form });
  return body.document.id;
}

// ── Originals ───────────────────────────────────────────────────────────────

type Original = {
  id: string; kind: string; title: string; deliveredBy: string; receivedAt: string; location: string; status: string; holder: string | null;
  movements: { id: string; action: string; person: string | null; location: string | null; at: string; recordedByName: string }[];
};

export function OriginalsCard({ caseId }: { caseId: string }) {
  const { data, error, reload } = useData<{ originals: Original[] }>(`/api/originals?caseId=${caseId}`);
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<Original | null>(null);
  return (
    <section className="card">
      <header className="card-head"><h2><Stamp size={18} /> عهدة الأصول</h2><button className="link-btn" onClick={() => setAdding(true)}><Plus size={15} /> استلام أصل</button></header>
      {!data ? <Loader error={error} retry={reload} /> : data.originals.length === 0 ? <Empty title="لا توجد أصول لدى المكتب" hint="سجّل أصل الوكالة أو العقد عند استلامه." /> : (
        <ul className="rows">{data.originals.map((item) => (
          <li key={item.id}>
            <span>{originalKinds[item.kind]}: {item.title}<small>{item.status === "IN_OFFICE" ? `محفوظ في: ${item.location}` : item.status === "CHECKED_OUT" ? `مع ${item.holder}` : `سُلّم إلى ${item.holder}`} · سلّمه {item.deliveredBy} في {formatDate(item.receivedAt)}</small></span>
            <Pill tone={item.status === "IN_OFFICE" ? "good" : item.status === "CHECKED_OUT" ? "warn" : "neutral"}>{originalStatuses[item.status]}</Pill>
            <span className="row-actions">
              {item.status !== "RETURNED" && <button className="btn btn-ghost btn-sm" onClick={() => setMoving(item)}>حركة</button>}
              <a className="icon-btn" aria-label="طباعة سند" href={`/print/original/${item.id}`} target="_blank" rel="noreferrer"><Printer size={15} /></a>
            </span>
          </li>
        ))}</ul>
      )}
      {adding && (
        <FormModal
          title="استلام أصل من الموكل"
          fields={[
            { name: "kind", label: "النوع", type: "select", required: true, defaultValue: "POWER_OF_ATTORNEY", options: options(originalKinds) },
            { name: "title", label: "الوصف", required: true, placeholder: "وكالة عامة رقم ..." },
            { name: "deliveredBy", label: "من سلّمه للمكتب", required: true },
            { name: "receivedAt", label: "تاريخ الاستلام", type: "date", required: true, defaultValue: todayInput() },
            { name: "location", label: "مكان الحفظ في المكتب", required: true, placeholder: "الخزنة — ملف 12", wide: true },
            { name: "notes", label: "ملاحظات", type: "textarea", rows: 2 },
          ]}
          onClose={() => setAdding(false)}
          onSubmit={async (values) => { await send("/api/originals", "POST", { ...values, caseId }); await reload(); }}
        />
      )}
      {moving && (
        <FormModal
          title={`حركة: ${moving.title}`}
          fields={[
            { name: "action", label: "الحركة", type: "select", required: true, defaultValue: moving.status === "CHECKED_OUT" ? "CHECKED_IN" : "CHECKED_OUT", options: options(originalActions).filter(([key]) => key !== "RECEIVED" && (moving.status === "CHECKED_OUT" ? key !== "CHECKED_OUT" : key !== "CHECKED_IN")) },
            { name: "person", label: "اسم من استلمه (للإخراج والتسليم)" },
            { name: "location", label: "مكان الحفظ (عند الإعادة أو النقل)" },
            { name: "note", label: "ملاحظة", type: "textarea", rows: 2 },
          ]}
          note="عند تسليم الأصل للموكل يُقفل سجله، ويمكنك طباعة سند التسليم من زر الطباعة."
          onClose={() => setMoving(null)}
          onSubmit={async (values) => { await send(`/api/originals?id=${moving.id}`, "PATCH", values); await reload(); }}
        />
      )}
    </section>
  );
}

// ── Filings ─────────────────────────────────────────────────────────────────

type Filing = { id: string; title: string; kind: string; status: string; court: string | null; dueAt: string | null; filedAt: string | null; incomingNumber: string | null; receiptDocumentId: string | null; filedByName: string | null };

export function FilingsCard({ caseId, drafts }: { caseId: string; drafts: { id: string; title: string; status: string }[] }) {
  const { data, error, reload } = useData<{ filings: Filing[]; untracked: { id: string; title: string }[] }>(`/api/filings?caseId=${caseId}`);
  const [adding, setAdding] = useState<{ draftId?: string; title?: string } | null>(null);
  const [filing, setFiling] = useState<Filing | null>(null);
  return (
    <section className="card">
      <header className="card-head"><h2><Landmark size={18} /> الإيداعات لدى المحكمة</h2><button className="link-btn" onClick={() => setAdding({})}><Plus size={15} /> مذكرة أو طلب</button></header>
      {data?.untracked.length ? (
        <div className="notice notice-gold">مسودات معتمدة لم يُسجَّل إيداعها: {data.untracked.map((draft) => <button key={draft.id} className="link-btn" onClick={() => setAdding({ draftId: draft.id, title: draft.title })}>{draft.title}</button>)}</div>
      ) : null}
      {!data ? <Loader error={error} retry={reload} /> : data.filings.length === 0 ? <Empty title="لا توجد إيداعات" hint="سجّل كل مذكرة أو طلب، ثم حالته عند تقديمه." /> : (
        <ul className="rows">{data.filings.map((item) => (
          <li key={item.id}>
            <span>{filingKinds[item.kind]}: {item.title}<small>{item.status === "FILED" ? `أودعت ${item.filedAt ? formatDate(item.filedAt) : ""} · وارد ${item.incomingNumber ?? "—"} · ${item.filedByName ?? ""}` : item.dueAt ? `آخر موعد ${formatDate(item.dueAt)}` : "بلا موعد محدد"}</small></span>
            <Pill tone={item.status === "FILED" ? "good" : item.status === "READY" ? "warn" : "neutral"}>{filingStatuses[item.status]}</Pill>
            <span className="row-actions">
              {item.receiptDocumentId && <a className="btn btn-ghost btn-sm" href={`/api/documents/file?id=${item.receiptDocumentId}`} target="_blank" rel="noreferrer">الإيصال</a>}
              {item.status === "READY" && <button className="btn btn-gold btn-sm" onClick={() => setFiling(item)}>سجّل الإيداع</button>}
            </span>
          </li>
        ))}</ul>
      )}
      {adding && (
        <FormModal
          title="مذكرة أو طلب للتقديم"
          fields={[
            { name: "title", label: "العنوان", required: true, defaultValue: adding.title, wide: true },
            { name: "kind", label: "النوع", type: "select", required: true, defaultValue: "MEMO", options: options(filingKinds) },
            { name: "draftId", label: "من مسودة (اختياري)", type: "select", defaultValue: adding.draftId, options: drafts.map((draft) => [draft.id, draft.title]) },
            { name: "court", label: "المحكمة" },
            { name: "dueAt", label: "آخر موعد للتقديم", type: "date" },
          ]}
          onClose={() => setAdding(null)}
          onSubmit={async (values) => { await send("/api/filings", "POST", { ...values, caseId }); await reload(); }}
        />
      )}
      {filing && <FileFiling caseId={caseId} filing={filing} onClose={() => setFiling(null)} onDone={reload} />}
    </section>
  );
}

function FileFiling({ caseId, filing, onClose, onDone }: { caseId: string; filing: Filing; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const receipt = form.get("receipt");
      const receiptDocumentId = receipt instanceof File && receipt.size ? await uploadToCase(caseId, receipt, `إيصال تقديم — ${filing.title}`) : undefined;
      await send(`/api/filings?id=${filing.id}`, "PATCH", {
        status: "FILED", filedAt: new Date(`${form.get("filedAt")}T09:00:00+03:00`).toISOString(), incomingNumber: String(form.get("incomingNumber") ?? "").trim(), receiptDocumentId,
      });
      await onDone();
      onClose();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "تعذر الحفظ.");
      setBusy(false);
    }
  }
  return (
    <Modal title={`تسجيل إيداع: ${filing.title}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label><span>تاريخ الإيداع *</span><input name="filedAt" type="date" required defaultValue={todayInput()} /></label>
        <label><span>رقم الوارد *</span><input name="incomingNumber" required dir="ltr" /></label>
        <label className="wide"><span>إيصال التقديم (صورة أو PDF)</span><input name="receipt" type="file" /></label>
        <div className="wide"><ErrorNote text={error} /></div>
        <div className="form-actions wide"><button type="button" className="btn btn-ghost" onClick={onClose}>إلغاء</button><button className="btn btn-gold" disabled={busy}>{busy ? "جارٍ الحفظ..." : "تسجيل الإيداع"}</button></div>
      </form>
    </Modal>
  );
}

// ── Client approvals ────────────────────────────────────────────────────────

type Approval = { id: string; kind: string; title: string; body: string; amount: string | null; status: string; responseNote: string | null; viewedAt: string | null; respondedAt: string | null; createdAt: string; requestedByName: string };

export function ApprovalsCard({ caseId }: { caseId: string }) {
  const user = useUser();
  const office = user.role !== "TRAINEE_LAWYER";
  const { data, error, reload } = useData<{ approvals: Approval[] }>(`/api/approvals?caseId=${caseId}`);
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Approval | null>(null);
  return (
    <section className="card">
      <header className="card-head"><h2><Handshake size={18} /> موافقات الموكل</h2>{office && <button className="link-btn" onClick={() => setAdding(true)}><Send size={15} /> طلب موافقة</button>}</header>
      {!data ? <Loader error={error} retry={reload} /> : data.approvals.length === 0 ? <Empty title="لا توجد طلبات موافقة" hint="اطلب موافقة الموكل على تسوية أو مصروف من بوابة العملاء." /> : (
        <ul className="rows">{data.approvals.map((item) => (
          <li key={item.id}>
            <button className="plain-btn" onClick={() => setOpen(item)}>{approvalKinds[item.kind]}: {item.title}<small>أُرسل {formatDate(item.createdAt)}{item.viewedAt ? " · اطّلع عليه الموكل" : ""}{item.respondedAt ? ` · رد ${formatDateTime(item.respondedAt)}` : ""}</small></button>
            <Pill tone={item.status === "APPROVED" ? "good" : item.status === "REJECTED" ? "bad" : item.status === "PENDING" ? "warn" : "neutral"}>{approvalStatuses[item.status]}</Pill>
          </li>
        ))}</ul>
      )}
      {adding && (
        <FormModal
          title="طلب موافقة من الموكل"
          fields={[
            { name: "kind", label: "النوع", type: "select", required: true, defaultValue: "SETTLEMENT", options: options(approvalKinds) },
            { name: "amount", label: "المبلغ بالدينار (إن وجد)", type: "number" },
            { name: "title", label: "العنوان", required: true, wide: true },
            { name: "body", label: "النص الذي سيراه الموكل", type: "textarea", required: true, rows: 6 },
          ]}
          note="يُحفظ النص كما أُرسل ولا يمكن تعديله بعد الإرسال، ويظهر للموكل في بوابة العملاء مع زرّي الموافقة والرفض."
          submitLabel="إرسال للموكل"
          onClose={() => setAdding(false)}
          onSubmit={async (values) => { await send("/api/approvals", "POST", { ...values, caseId }); await reload(); }}
        />
      )}
      {open && (
        <Modal title={open.title} onClose={() => setOpen(null)}>
          <p className="form-note">النص كما رآه الموكل{open.amount ? ` · المبلغ ${money(open.amount)}` : ""}:</p>
          <div className="viewer-page">{open.body}</div>
          <p className="confirm-body"><b>الحالة:</b> {approvalStatuses[open.status]}{open.respondedAt ? ` في ${formatDateTime(open.respondedAt)}` : ""}{open.responseNote ? ` — «${open.responseNote}»` : ""}</p>
          <div className="form-actions">
            {office && open.status === "PENDING" && <button className="btn btn-danger" onClick={async () => { await send(`/api/approvals?id=${open.id}`, "DELETE"); setOpen(null); await reload(); }}>سحب الطلب</button>}
            <button className="btn btn-ghost" onClick={() => setOpen(null)}>إغلاق</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

// ── Service of process ──────────────────────────────────────────────────────

type Party = { id: string; name: string; role: string; address: string | null; servedAt: string | null; state: string; attempts: { id: string; method: string; attemptedAt: string; result: string; notes: string | null; proofDocumentId: string | null }[] };

export function ServiceCard({ caseId, opposing }: { caseId: string; opposing: string[] }) {
  const { data, error, reload } = useData<{ parties: Party[] }>(`/api/service?caseId=${caseId}`);
  const [adding, setAdding] = useState(false);
  const [attempt, setAttempt] = useState<Party | null>(null);
  return (
    <section className="card">
      <header className="card-head"><h2><Users size={18} /> التبليغات</h2><button className="link-btn" onClick={() => setAdding(true)}><Plus size={15} /> طرف للتبليغ</button></header>
      {!data ? <Loader error={error} retry={reload} /> : data.parties.length === 0 ? <Empty title="لا توجد أطراف للتبليغ" /> : (
        <ul className="rows">{data.parties.map((party) => {
          const [label, tone] = serviceStates[party.state] ?? ["—", "neutral"];
          const last = party.attempts.at(-1);
          return (
            <li key={party.id}>
              <span>{party.name} · {party.role}<small>{last ? `${party.attempts.length} محاولة · آخرها ${serviceMethods[last.method]} ${formatDate(last.attemptedAt)}: ${serviceResults[last.result]}` : party.address ?? "لم تُسجل محاولة"}</small></span>
              <Pill tone={tone}>{label}</Pill>
              {!party.servedAt && <button className="btn btn-ghost btn-sm" onClick={() => setAttempt(party)}>محاولة تبليغ</button>}
            </li>
          );
        })}</ul>
      )}
      {adding && (
        <FormModal
          title="طرف للتبليغ"
          fields={[
            { name: "name", label: "الاسم", required: true, defaultValue: opposing[0] },
            { name: "role", label: "الصفة", required: true, defaultValue: "مدعى عليه" },
            { name: "address", label: "عنوان التبليغ", wide: true },
          ]}
          onClose={() => setAdding(false)}
          onSubmit={async (values) => { await send("/api/service", "POST", { ...values, caseId }); await reload(); }}
        />
      )}
      {attempt && <ServiceAttempt caseId={caseId} party={attempt} onClose={() => setAttempt(null)} onDone={reload} />}
    </section>
  );
}

function ServiceAttempt({ caseId, party, onClose, onDone }: { caseId: string; party: Party; onClose: () => void; onDone: () => Promise<unknown> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const proof = form.get("proof");
      const proofDocumentId = proof instanceof File && proof.size ? await uploadToCase(caseId, proof, `إثبات تبليغ — ${party.name}`) : undefined;
      await send("/api/service?action=attempt", "POST", {
        partyId: party.id, method: form.get("method"), result: form.get("result"), notes: String(form.get("notes") ?? "").trim() || undefined, proofDocumentId,
        attemptedAt: new Date(`${form.get("attemptedAt")}T09:00:00+03:00`).toISOString(),
      });
      await onDone();
      onClose();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "تعذر الحفظ.");
      setBusy(false);
    }
  }
  return (
    <Modal title={`محاولة تبليغ: ${party.name}`} onClose={onClose}>
      <form className="form-grid" onSubmit={submit}>
        <label><span>طريقة التبليغ *</span><select name="method" required>{options(serviceMethods).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label><span>التاريخ *</span><input name="attemptedAt" type="date" required defaultValue={todayInput()} /></label>
        <label><span>النتيجة *</span><select name="result" required defaultValue="PENDING">{options(serviceResults).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label><span>الإثبات (شرحات المحضر أو إيصال البريد)</span><input name="proof" type="file" /></label>
        <label className="wide"><span>ملاحظات</span><textarea name="notes" rows={2} /></label>
        <div className="wide"><ErrorNote text={error} /></div>
        <div className="form-actions wide"><button type="button" className="btn btn-ghost" onClick={onClose}>إلغاء</button><button className="btn btn-gold" disabled={busy}>{busy ? "جارٍ الحفظ..." : "حفظ"}</button></div>
      </form>
    </Modal>
  );
}

// ── Money claims ────────────────────────────────────────────────────────────

type ClaimLine = { on: string; description: string; days: number; interest: number; charge: number; payment: number; toFees: number; toInterest: number; toPrincipal: number; balance: number };
type Claim = {
  id: string; title: string; principal: string; startsOn: string; annualRate: string; rateBasis: string | null;
  entries: { id: string; kind: string; on: string; amount: string; description: string | null }[];
  computed: { lines: ClaimLine[]; totals: { principal: number; interest: number; fees: number; total: number; paid: number; overpaid: number } };
  statements: { id: string; asOf: string; total: string; approvedByName: string; approvedAt: string }[];
};

export function ClaimsCard({ caseId }: { caseId: string }) {
  const user = useUser();
  const [asOf, setAsOf] = useState(todayInput());
  const { data, error, reload } = useData<{ claims: Claim[] }>(`/api/claims?caseId=${caseId}&asOf=${new Date(`${asOf}T23:59:00+03:00`).toISOString()}`);
  const [adding, setAdding] = useState(false);
  const [entry, setEntry] = useState<Claim | null>(null);
  const [shown, setShown] = useState<Claim | null>(null);
  const lawyer = user.role !== "SECRETARY";
  return (
    <section className="card">
      <header className="card-head"><h2><Calculator size={18} /> المطالبات المالية</h2><button className="link-btn" onClick={() => setAdding(true)}><Plus size={15} /> مطالبة</button></header>
      {!data ? <Loader error={error} retry={reload} /> : data.claims.length === 0 ? <Empty title="لا توجد مطالبات مالية" hint="أدخل أصل الدين والدفعات والفوائد لتطلع كشف احتساب." /> : (
        <>
          <label className="filters"><span>الكشف بتاريخ</span><input type="date" value={asOf} onChange={(event) => setAsOf(event.target.value)} /></label>
          <ul className="rows">{data.claims.map((claim) => (
            <li key={claim.id}>
              <button className="plain-btn" onClick={() => setShown(claim)}>{claim.title}<small>أصل {money(claim.principal)} · فائدة {Number(claim.annualRate)}% · مدفوع {money(claim.computed.totals.paid)}</small></button>
              <b>{money(claim.computed.totals.total)}</b>
              <button className="btn btn-ghost btn-sm" onClick={() => setEntry(claim)}>دفعة أو رسوم</button>
            </li>
          ))}</ul>
        </>
      )}
      {adding && (
        <FormModal
          title="مطالبة مالية"
          fields={[
            { name: "title", label: "العنوان", required: true, wide: true, placeholder: "قيمة فواتير غير مسددة" },
            { name: "principal", label: "أصل الدين بالدينار", type: "number", required: true },
            { name: "startsOn", label: "تاريخ الاستحقاق", type: "date", required: true },
            { name: "annualRate", label: "الفائدة السنوية %", type: "number", defaultValue: "0" },
            { name: "rateBasis", label: "سند الفائدة (العقد أو القانون)" },
          ]}
          note="تُحسب الفائدة بسيطة يومياً على أصل الدين غير المسدد، وتُخصم الدفعة من الرسوم ثم الفائدة ثم الأصل."
          onClose={() => setAdding(false)}
          onSubmit={async (values) => { await send("/api/claims", "POST", { ...values, caseId, annualRate: Number(values.annualRate ?? 0) }); await reload(); }}
        />
      )}
      {entry && (
        <FormModal
          title={`قيد على: ${entry.title}`}
          fields={[
            { name: "kind", label: "النوع", type: "select", required: true, defaultValue: "PAYMENT", options: [["PAYMENT", "دفعة جزئية"], ["FEE", "رسوم أو مصاريف تُضاف"]] },
            { name: "on", label: "التاريخ", type: "date", required: true, defaultValue: todayInput() },
            { name: "amount", label: "المبلغ بالدينار", type: "number", required: true },
            { name: "description", label: "الوصف" },
          ]}
          onClose={() => setEntry(null)}
          onSubmit={async (values) => { await send("/api/claims?action=entry", "POST", { ...values, claimId: entry.id }); await reload(); }}
        />
      )}
      {shown && (
        <Modal title={`كشف احتساب: ${shown.title}`} onClose={() => setShown(null)} wide>
          <p className="form-note">بتاريخ {asOf.replaceAll("-", "/")} · فائدة بسيطة {Number(shown.annualRate)}% سنوياً{shown.rateBasis ? ` (${shown.rateBasis})` : ""}.</p>
          <div className="table-wrap"><table>
            <thead><tr><th>التاريخ</th><th>البيان</th><th>أيام</th><th>فائدة مستحقة</th><th>إضافة</th><th>دفعة</th><th>إلى الرسوم/الفائدة/الأصل</th><th>الرصيد</th></tr></thead>
            <tbody>{shown.computed.lines.map((line, index) => (
              <tr key={index}><td>{formatDate(line.on)}</td><td>{line.description}</td><td>{line.days || "—"}</td><td>{line.interest ? money(line.interest) : "—"}</td><td>{line.charge ? money(line.charge) : "—"}</td><td>{line.payment ? money(line.payment) : "—"}</td><td>{line.payment ? `${money(line.toFees)} / ${money(line.toInterest)} / ${money(line.toPrincipal)}` : "—"}</td><td><b>{money(line.balance)}</b></td></tr>
            ))}</tbody>
          </table></div>
          <dl className="money-facts"><div><dt>الأصل المتبقي</dt><dd>{money(shown.computed.totals.principal)}</dd></div><div><dt>الفائدة</dt><dd>{money(shown.computed.totals.interest)}</dd></div><div><dt>الرسوم</dt><dd>{money(shown.computed.totals.fees)}</dd></div><div><dt>الإجمالي</dt><dd>{money(shown.computed.totals.total)}</dd></div></dl>
          {shown.entries.length > 0 && <ul className="rows">{shown.entries.map((item) => <li key={item.id}><span>{item.kind === "PAYMENT" ? "دفعة" : "رسوم"} {money(item.amount)}<small>{formatDate(item.on)} {item.description ?? ""}</small></span><button className="icon-btn" aria-label="حذف القيد" onClick={async () => { await send(`/api/claims?id=${item.id}`, "DELETE"); setShown(null); await reload(); }}><Trash2 size={15} /></button></li>)}</ul>}
          {shown.statements.length > 0 && <><h3>كشوف معتمدة</h3><ul className="rows">{shown.statements.map((item) => <li key={item.id}><span>بتاريخ {formatDate(item.asOf)}: {money(item.total)}<small>اعتمده {item.approvedByName} في {formatDateTime(item.approvedAt)}</small></span><a className="icon-btn" aria-label="طباعة الكشف" href={`/print/claim/${item.id}`} target="_blank" rel="noreferrer"><Printer size={15} /></a></li>)}</ul></>}
          <div className="form-actions">
            {lawyer && <button className="btn btn-gold" onClick={async () => { await send("/api/claims?action=approve", "POST", { claimId: shown.id, asOf: new Date(`${asOf}T23:59:00+03:00`).toISOString() }); setShown(null); await reload(); }}><BadgeCheck size={16} /> اعتماد الكشف بهذا التاريخ</button>}
            <button className="btn btn-ghost" onClick={() => setShown(null)}>إغلاق</button>
          </div>
        </Modal>
      )}
    </section>
  );
}

// ── Estate ──────────────────────────────────────────────────────────────────

type Estate = {
  heirs: { id: string; name: string; relation: string; share: string | null; phone: string | null }[];
  assets: { id: string; kind: string; description: string; value: string | null; status: string; documents: { name: string; received: boolean }[] }[];
  debts: { id: string; creditor: string; amount: string; status: string }[];
  totals: { assets: number; debts: number; net: number; open: number };
};

export function EstateCard({ caseId, startOpen }: { caseId: string; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const { data, error, reload } = useData<Estate>(open ? `/api/estate?caseId=${caseId}` : null);
  const [adding, setAdding] = useState<"" | "heir" | "asset" | "debt">("");
  const patch = async (type: string, id: string, body: object) => { await send(`/api/estate?id=${id}`, "PATCH", { type, ...body }); await reload(); };
  if (!open) return <section className="card"><header className="card-head"><h2><ScrollText size={18} /> التركة</h2><button className="link-btn" onClick={() => setOpen(true)}><Plus size={15} /> فتح سجل تركة</button></header></section>;
  const fields: Record<string, Field[]> = {
    heir: [{ name: "name", label: "اسم الوارث", required: true }, { name: "relation", label: "صلة القرابة", required: true }, { name: "share", label: "الحصة الإرثية" }, { name: "phone", label: "الهاتف", type: "tel" }],
    asset: [{ name: "kind", label: "النوع", required: true, placeholder: "عقار، مركبة، حساب بنكي، أسهم" }, { name: "value", label: "القيمة التقديرية", type: "number" }, { name: "description", label: "الوصف", required: true, wide: true }, { name: "requiredDocuments", label: "المستندات المطلوبة (سطر لكل مستند)", type: "textarea", rows: 3 }],
    debt: [{ name: "creditor", label: "الدائن", required: true }, { name: "amount", label: "المبلغ", type: "number", required: true }],
  };
  return (
    <section className="card">
      <header className="card-head"><h2><ScrollText size={18} /> التركة وحصر الأصول</h2>
        <span className="row-actions"><button className="link-btn" onClick={() => setAdding("heir")}>+ وارث</button><button className="link-btn" onClick={() => setAdding("asset")}>+ أصل</button><button className="link-btn" onClick={() => setAdding("debt")}>+ دين</button></span>
      </header>
      {!data ? <Loader error={error} retry={reload} /> : (
        <>
          <dl className="money-facts"><div><dt>قيمة الأصول</dt><dd>{money(data.totals.assets)}</dd></div><div><dt>الديون القائمة</dt><dd>{money(data.totals.debts)}</dd></div><div><dt>الصافي</dt><dd>{money(data.totals.net)}</dd></div><div><dt>أصول لم تُنقل</dt><dd>{data.totals.open}</dd></div></dl>
          <h3>الورثة ({data.heirs.length})</h3>
          {data.heirs.length === 0 ? <p className="muted">لم يُسجل ورثة.</p> : <ul className="rows">{data.heirs.map((item) => <li key={item.id}><span>{item.name}<small>{item.relation}{item.share ? ` · الحصة ${item.share}` : ""}{item.phone ? ` · ${item.phone}` : ""}</small></span><button className="icon-btn" aria-label="حذف" onClick={() => patch("heir", item.id, { remove: true })}><Trash2 size={14} /></button></li>)}</ul>}
          <h3>الأصول ({data.assets.length})</h3>
          {data.assets.length === 0 ? <p className="muted">لم تُسجل أصول.</p> : <ul className="rows">{data.assets.map((item) => (
            <li key={item.id} className="estate-asset">
              <span>{item.kind}: {item.description}<small>{item.value ? money(item.value) : "قيمة غير مقدرة"}</small>
                {item.documents.length > 0 && <span className="doc-checks">{item.documents.map((doc, index) => (
                  <label key={doc.name} className="check"><input type="checkbox" checked={doc.received} onChange={() => patch("asset", item.id, { documents: item.documents.map((entry, at) => at === index ? { ...entry, received: !entry.received } : entry) })} /> {doc.name}</label>
                ))}</span>}
              </span>
              <select className="mini-select" value={item.status} aria-label="حالة الأصل" onChange={(event) => patch("asset", item.id, { status: event.target.value })}>{options(assetStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
            </li>
          ))}</ul>}
          <h3>الديون ({data.debts.length})</h3>
          {data.debts.length === 0 ? <p className="muted">لا ديون مسجلة.</p> : <ul className="rows">{data.debts.map((item) => (
            <li key={item.id}><span>{item.creditor}<small>{money(item.amount)}</small></span><select className="mini-select" value={item.status} aria-label="حالة الدين" onChange={(event) => patch("debt", item.id, { status: event.target.value })}>{options(debtStatuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></li>
          ))}</ul>}
        </>
      )}
      {adding && (
        <FormModal
          title={adding === "heir" ? "وارث" : adding === "asset" ? "أصل من أصول التركة" : "دين على التركة"}
          fields={fields[adding]}
          onClose={() => setAdding("")}
          onSubmit={async (values) => {
            const body: Record<string, unknown> = { ...values, type: adding, caseId };
            if (adding === "asset") body.requiredDocuments = String(values.requiredDocuments ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
            await send("/api/estate", "POST", body);
            await reload();
          }}
        />
      )}
    </section>
  );
}

// ── Correspondents ──────────────────────────────────────────────────────────

type Assignment = { id: string; task: string; dueAt: string | null; expiresAt: string; status: string; openedAt: string | null; resultNote: string | null; resultAt: string | null; expenseAmount: string | null; expenseRecorded: boolean; correspondent: { name: string; phone: string; governorate: string | null } };

export function CorrespondentsCard({ caseId, documents }: { caseId: string; documents: Doc[] }) {
  const user = useUser();
  const office = user.role !== "TRAINEE_LAWYER";
  const { data, error, reload } = useData<{ correspondents: { id: string; name: string; governorate: string | null; phone: string }[]; assignments: Assignment[] }>(`/api/correspondents?caseId=${caseId}`);
  const [assigning, setAssigning] = useState(false);
  const [link, setLink] = useState<{ url: string; phone: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <section className="card">
      <header className="card-head"><h2><UserRoundCheck size={18} /> المحامون المراسلون</h2>{office && <button className="link-btn" onClick={() => setAssigning(true)}><Send size={15} /> تكليف مراسل</button>}</header>
      {!data ? <Loader error={error} retry={reload} /> : data.assignments.length === 0 ? <Empty title="لا تكليفات" hint="كلّف محامياً بحضور جلسة أو إجراء في محافظة أخرى." /> : (
        <ul className="rows">{data.assignments.map((item) => (
          <li key={item.id}>
            <span>{item.correspondent.name}{item.correspondent.governorate ? ` (${item.correspondent.governorate})` : ""}<small>{item.task.slice(0, 120)}{item.resultNote ? ` — النتيجة: ${item.resultNote.slice(0, 160)}` : item.openedAt ? " — فتح الرابط" : ""}{item.expenseAmount ? ` — مصاريف ${money(item.expenseAmount)}` : ""}</small></span>
            <Pill tone={item.status === "DONE" ? "good" : item.status === "SENT" ? "info" : "neutral"}>{assignmentStatuses[item.status]}</Pill>
            {office && item.status === "DONE" && item.expenseAmount && !item.expenseRecorded && <button className="btn btn-ghost btn-sm" onClick={async () => { await send(`/api/correspondents?id=${item.id}`, "PATCH", { action: "record-expense" }); await reload(); }}>سجّل المصاريف</button>}
            {office && item.status === "SENT" && <button className="btn btn-ghost btn-sm" onClick={async () => { await send(`/api/correspondents?id=${item.id}`, "PATCH", { action: "cancel" }); await reload(); }}>إلغاء الرابط</button>}
          </li>
        ))}</ul>
      )}
      {assigning && data && <AssignCorrespondent caseId={caseId} correspondents={data.correspondents} documents={documents} onClose={() => setAssigning(false)} onDone={async (result) => { setLink(result); await reload(); }} />}
      {link && (
        <Modal title="رابط التكليف" onClose={() => { setLink(null); setCopied(false); }}>
          <p className="confirm-body">أرسل هذا الرابط إلى {link.name}. يظهر مرة واحدة فقط، ويعمل حتى تنتهي صلاحيته أو تلغيه.</p>
          <div className="viewer-page" dir="ltr">{link.url}</div>
          <div className="form-actions">
            <button className="btn btn-ghost" onClick={async () => setCopied(await copyText(link.url))}><Copy size={15} /> {copied ? "نُسخ" : "نسخ الرابط"}</button>
            <a className="btn btn-gold" target="_blank" rel="noreferrer" href={`https://wa.me/${link.phone.replace(/\D/g, "").replace(/^0/, "962")}?text=${encodeURIComponent(`تكليف من المكتب، التفاصيل والمستندات وإرسال النتيجة من هذا الرابط:\n${link.url}`)}`}><Link2 size={15} /> إرسال عبر واتساب</a>
          </div>
        </Modal>
      )}
    </section>
  );
}

function AssignCorrespondent({ caseId, correspondents, documents, onClose, onDone }: {
  caseId: string; correspondents: { id: string; name: string; governorate: string | null; phone: string }[]; documents: Doc[];
  onClose: () => void; onDone: (link: { url: string; phone: string; name: string }) => Promise<unknown>;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(correspondents.length === 0);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      let correspondentId = String(form.get("correspondentId") ?? "");
      let person = correspondents.find((item) => item.id === correspondentId);
      if (creating) {
        const created = await send<{ correspondent: { id: string; name: string; phone: string; governorate: string | null } }>("/api/correspondents", "POST", {
          name: form.get("name"), phone: form.get("phone"), governorate: String(form.get("governorate") ?? "").trim() || undefined,
        });
        correspondentId = created.correspondent.id;
        person = created.correspondent;
      }
      const due = String(form.get("dueAt") ?? "");
      const body = await send<{ link: string }>("/api/correspondents?action=assign", "POST", {
        caseId, correspondentId, task: form.get("task"), documentIds: form.getAll("documentIds").map(String), validDays: Number(form.get("validDays") || 14),
        dueAt: due ? new Date(`${due}T09:00:00+03:00`).toISOString() : undefined,
      });
      await onDone({ url: body.link, phone: person?.phone ?? "", name: person?.name ?? "" });
      onClose();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "تعذر الإرسال.");
      setBusy(false);
    }
  }
  return (
    <Modal title="تكليف محامٍ مراسل" onClose={onClose} wide>
      <form className="form-grid" onSubmit={submit}>
        {creating ? (
          <>
            <label><span>اسم المحامي *</span><input name="name" required /></label>
            <label><span>الهاتف *</span><input name="phone" required type="tel" dir="ltr" /></label>
            <label><span>المحافظة</span><input name="governorate" /></label>
            {correspondents.length > 0 && <button type="button" className="link-btn" onClick={() => setCreating(false)}>اختيار من القائمة</button>}
          </>
        ) : (
          <>
            <label><span>المحامي المراسل *</span><select name="correspondentId" required>{correspondents.map((item) => <option key={item.id} value={item.id}>{item.name}{item.governorate ? ` — ${item.governorate}` : ""}</option>)}</select></label>
            <button type="button" className="link-btn" onClick={() => setCreating(true)}>+ محامٍ جديد</button>
          </>
        )}
        <label className="wide"><span>المطلوب *</span><textarea name="task" required rows={4} placeholder="حضور جلسة يوم ... أمام محكمة صلح إربد، وطلب التأجيل لتقديم البينات." /></label>
        <label><span>الموعد المطلوب</span><input name="dueAt" type="date" /></label>
        <label><span>صلاحية الرابط بالأيام</span><input name="validDays" type="number" min={1} max={60} defaultValue={14} /></label>
        <fieldset className="wide doc-checks"><legend>المستندات التي يراها المراسل</legend>
          {documents.length === 0 ? <p className="muted">لا مستندات في الملف.</p> : documents.map((doc) => <label key={doc.id} className="check"><input type="checkbox" name="documentIds" value={doc.id} /> {doc.title}</label>)}
        </fieldset>
        <div className="wide"><ErrorNote text={error} /></div>
        <div className="form-actions wide"><button type="button" className="btn btn-ghost" onClick={onClose}>إلغاء</button><button className="btn btn-gold" disabled={busy}>{busy ? "جارٍ الإرسال..." : "إنشاء رابط التكليف"}</button></div>
      </form>
    </Modal>
  );
}

// ── Closing ─────────────────────────────────────────────────────────────────

type Closing = {
  case: { status: string; archivedAt: string | null };
  closing: { feesSettled: boolean; expensesSettled: boolean; originalsReturned: boolean; finalCopyDelivered: boolean; notes: string | null; completedAt: string | null } | null;
  balance: number | null; unbilledExpenses: { amount: number; count: number };
  originalsHeld: { id: string; title: string; status: string; holder: string | null }[];
  pendingApprovals: number; openTasks: number; upcomingHearings: number; readyFilings: number;
};

export function ClosingModal({ caseId, onClose, onArchived }: { caseId: string; onClose: () => void; onArchived: () => Promise<unknown> }) {
  const user = useUser();
  const senior = user.role === "SENIOR_LAWYER";
  const { data, error, reload } = useData<Closing>(`/api/cases/closing?caseId=${caseId}`);
  const [issue, setIssue] = useState("");
  const [confirming, setConfirming] = useState(false);
  const tick = async (field: string, value: boolean) => {
    setIssue("");
    try { await send(`/api/cases/closing?caseId=${caseId}`, "PATCH", { [field]: value }); await reload(); } catch (problem) { setIssue(problem instanceof Error ? problem.message : "تعذر الحفظ."); }
  };
  const item = (field: keyof NonNullable<Closing["closing"]>, label: string, fact: ReactNode) => (
    <li key={field}>
      <label className="check"><input type="checkbox" disabled={!senior || Boolean(data?.case.archivedAt)} checked={Boolean(data?.closing?.[field])} onChange={(event) => tick(field, event.target.checked)} /> <b>{label}</b></label>
      <small>{fact}</small>
    </li>
  );
  const done = data?.closing && data.closing.feesSettled && data.closing.expensesSettled && data.closing.originalsReturned && data.closing.finalCopyDelivered;
  return (
    <Modal title="إغلاق القضية وتسليمها للموكل" onClose={onClose} wide>
      {!data ? <Loader error={error} retry={reload} /> : (
        <>
          {data.case.archivedAt && <div className="notice notice-gold">أُرشفت هذه القضية في {formatDate(data.case.archivedAt)}.</div>}
          <ul className="rows closing-list">
            {item("feesSettled", "تصفية الأتعاب", data.balance === null ? "يراها المحامي صاحب المكتب." : data.balance > 0 ? `المستحق غير المدفوع: ${money(data.balance)}` : "لا مستحقات على الموكل.")}
            {item("expensesSettled", "تصفية المصاريف", data.unbilledExpenses.count ? `${data.unbilledExpenses.count} مصروف قابل للفوترة غير مفوتر بقيمة ${money(data.unbilledExpenses.amount)}` : "لا مصاريف غير مفوترة.")}
            {item("originalsReturned", "إرجاع الأصول للموكل", data.originalsHeld.length ? `ما زال لدى المكتب: ${data.originalsHeld.map((original) => original.title).join("، ")}` : "لا أصول لدى المكتب.")}
            {item("finalCopyDelivered", "تسليم النسخة النهائية من الملف", <>نزّل الملف المرتب (كل المستندات مع ملخص القضية) وسلّمه للموكل. {senior && <a className="link-btn" href={`/api/cases/closing/export?caseId=${caseId}`}><Download size={14} /> تنزيل الملف النهائي</a>}</>)}
          </ul>
          {(data.pendingApprovals || data.openTasks || data.upcomingHearings || data.readyFilings) ? (
            <div className="notice notice-gold">قبل الأرشفة راجع: {[data.upcomingHearings && `${data.upcomingHearings} جلسة قادمة`, data.openTasks && `${data.openTasks} مهمة مفتوحة`, data.pendingApprovals && `${data.pendingApprovals} طلب موافقة معلّق`, data.readyFilings && `${data.readyFilings} مذكرة لم تُقدّم`].filter(Boolean).join("، ")}.</div>
          ) : null}
          <ErrorNote text={issue} />
          <div className="form-actions">
            <button className="btn btn-ghost" onClick={onClose}>إغلاق</button>
            {senior && !data.case.archivedAt && <button className="btn btn-gold" disabled={!done} onClick={() => setConfirming(true)}><Archive size={16} /> أرشفة القضية</button>}
          </div>
          {confirming && <Confirm title="أرشفة القضية" body="تُغلق القضية وتنتقل إلى الأرشيف، وتبقى متاحة للقراءة." action="أرشفة" onClose={() => setConfirming(false)} onConfirm={async () => { await send(`/api/cases/closing?caseId=${caseId}`, "POST", { archive: true }); await reload(); await onArchived(); }} />}
        </>
      )}
    </Modal>
  );
}

// ── Document tools: redaction, scan comparison, pre-filing check ───────────

type Finding = { kind: string; value: string };

export function RedactModal({ document, onClose, onDone }: { document: Doc; onClose: () => void; onDone: () => Promise<unknown> }) {
  const { data, error } = useData<{ findings: Finding[]; labels: Record<string, string> }>(`/api/documents/redact?id=${document.id}`);
  const [chosen, setChosen] = useState<Finding[] | null>(null);
  const [custom, setCustom] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const items = chosen ?? data?.findings ?? [];
  const all = [...(data?.findings ?? []), ...items.filter((item) => item.kind === "custom")];
  async function make() {
    const extra = custom.split("\n").map((line) => line.trim()).filter(Boolean).map((value) => ({ kind: "custom", value }));
    const final = [...items, ...extra];
    if (!final.length) { setIssue("اختر قيمة واحدة على الأقل."); return; }
    setBusy(true);
    setIssue("");
    try {
      const body = await send<{ document: { id: string } }>("/api/documents/redact", "POST", { id: document.id, items: final });
      await onDone();
      window.open(`/print/document/${body.document.id}`, "_blank");
      onClose();
    } catch (problem) {
      setIssue(problem instanceof Error ? problem.message : "تعذر إنشاء النسخة.");
      setBusy(false);
    }
  }
  return (
    <Modal title={`حجب البيانات: ${document.title}`} onClose={onClose} wide>
      {!data ? <Loader error={error} /> : (
        <>
          <p className="form-note">اقترح النظام ما يلي من نص المستند. أزل ما لا يلزم حجبه، وأضف ما تريد. تُنشأ نسخة جديدة يُحذف منها النص المحجوب فلا يُنسخ ولا يُبحث عنه، ويبقى الأصل في الملف كما هو.</p>
          {all.length === 0 ? <p className="muted">لم يُعثر على أرقام وطنية أو حسابات أو عناوين. أضفها يدوياً.</p> : (
            <ul className="rows">{all.map((item) => (
              <li key={`${item.kind}-${item.value}`}><label className="check"><input type="checkbox" checked={items.some((entry) => entry.value === item.value)} onChange={(event) => setChosen(event.target.checked ? [...items, item] : items.filter((entry) => entry.value !== item.value))} /> <b dir="auto">{item.value}</b></label><Pill>{data.labels[item.kind]}</Pill></li>
            ))}</ul>
          )}
          <label className="wide"><span>قيم إضافية للحجب (سطر لكل قيمة)</span><textarea rows={3} value={custom} onChange={(event) => setCustom(event.target.value)} /></label>
          <ErrorNote text={issue} />
          <div className="form-actions"><button className="btn btn-ghost" onClick={onClose}>إلغاء</button><button className="btn btn-gold" disabled={busy} onClick={make}><EyeOff size={16} /> {busy ? "جارٍ الإنشاء..." : "إنشاء نسخة PDF محجوبة"}</button></div>
        </>
      )}
    </Modal>
  );
}

/** Two documents side by side at chosen pages, for checking a note against its source. */
export function SideBySide({ left, right, onClose }: { left: { id: string; page: number }; right?: { id: string; page: number } | null; onClose: () => void }) {
  return (
    <Modal title="مراجعة جنباً إلى جنب" onClose={onClose} wide>
      <div className="side-by-side">
        <PagePane id={left.id} page={left.page} />
        {right && <PagePane id={right.id} page={right.page} />}
      </div>
    </Modal>
  );
}

function PagePane({ id, page }: { id: string; page: number }) {
  const { data, error } = useData<{ document: { title: string; pageCount: number; pages: { page: number; text: string }[] } }>(`/api/documents?id=${id}`);
  const [current, setCurrent] = useState(page);
  if (!data) return <Loader error={error} />;
  const text = data.document.pages.find((item) => item.page === current)?.text ?? "لا يوجد نص مقروء لهذه الصفحة.";
  return (
    <div className="pane">
      <div className="viewer-bar"><b>{data.document.title}</b><span className="viewer-nav"><button className="icon-btn" aria-label="السابقة" disabled={current <= 1} onClick={() => setCurrent(current - 1)}>‹</button>صفحة {current} من {data.document.pageCount || 1}<button className="icon-btn" aria-label="التالية" disabled={current >= data.document.pageCount} onClick={() => setCurrent(current + 1)}>›</button></span><a className="link-btn" href={`/api/documents/file?id=${id}`} target="_blank" rel="noreferrer">الملف</a></div>
      <div className="viewer-page">{text}</div>
    </div>
  );
}

type Difference = { kind: string; original: string | null; scan: string | null; originalPage: number | null; scanPage: number | null };

export function CompareModal({ documents, onClose }: { documents: Doc[]; onClose: () => void }) {
  const [pair, setPair] = useState<{ a: string; b: string } | null>(null);
  const { data, error } = useData<{ original: { id: string }; scan: { id: string }; differences: Difference[] }>(pair ? `/api/documents/check?mode=compare&a=${pair.a}&b=${pair.b}` : null);
  const [review, setReview] = useState<Difference | null>(null);
  const a = useRef<HTMLSelectElement>(null);
  const b = useRef<HTMLSelectElement>(null);
  return (
    <Modal title="مقارنة النسخة الموقّعة الممسوحة بالأصل" onClose={onClose} wide>
      <div className="form-grid">
        <label><span>الأصل (Word أو PDF)</span><select ref={a}>{documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.title}</option>)}</select></label>
        <label><span>النسخة الموقّعة الممسوحة</span><select ref={b} defaultValue={documents[1]?.id}>{documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.title}</option>)}</select></label>
        <div className="form-actions wide"><button className="btn btn-gold" onClick={() => a.current && b.current && setPair({ a: a.current.value, b: b.current.value })}><FileSearch size={16} /> قارن</button></div>
      </div>
      {pair && (!data ? <Loader error={error} /> : data.differences.length === 0 ? <div className="notice notice-gold">لم تظهر فروق في المبالغ أو التواريخ أو البنود.</div> : (
        <ul className="rows">{data.differences.map((item, index) => (
          <li key={index}>
            <button className="plain-btn" onClick={() => setReview(item)}><b>{scanKinds[item.kind]}</b><small>{item.original ? `الأصل: ${item.original.slice(0, 160)}` : ""}{item.original && item.scan ? " ← " : ""}{item.scan ? `الممسوحة: ${item.scan.slice(0, 160)}` : ""}</small></button>
            <Pill tone={item.kind === "amount" || item.kind === "date" ? "bad" : "warn"}>{item.scanPage ? `صفحة ${item.scanPage}` : item.originalPage ? `أصل ص${item.originalPage}` : "—"}</Pill>
          </li>
        ))}</ul>
      ))}
      {review && data && <SideBySide left={{ id: data.scan.id, page: review.scanPage ?? 1 }} right={{ id: data.original.id, page: review.originalPage ?? 1 }} onClose={() => setReview(null)} />}
    </Modal>
  );
}

type Note = { severity: string; message: string; docId: string; page: number; otherDocId?: string; otherPage?: number };

export function PreFilingModal({ documents, onClose }: { documents: Doc[]; onClose: () => void }) {
  const [main, setMain] = useState(documents[0]?.id ?? "");
  const [attached, setAttached] = useState<string[]>([]);
  const [query, setQuery] = useState<string | null>(null);
  const { data, error, reload } = useData<{ notes: Note[]; attachments: { id: string; title: string }[] }>(query);
  const [review, setReview] = useState<Note | null>(null);
  const ordered = [main, ...attached].filter(Boolean);
  return (
    <Modal title="قبل ما تقدّم: فحص اللائحة والمرفقات" onClose={onClose} wide>
      <div className="form-grid">
        <label className="wide"><span>اللائحة النهائية</span><select value={main} onChange={(event) => setMain(event.target.value)}>{documents.map((doc) => <option key={doc.id} value={doc.id}>{doc.title}</option>)}</select></label>
        <fieldset className="wide doc-checks"><legend>المرفقات بالترتيب (المبرز 1، 2، ...)</legend>
          {documents.filter((doc) => doc.id !== main).map((doc) => (
            <label key={doc.id} className="check"><input type="checkbox" checked={attached.includes(doc.id)} onChange={(event) => setAttached(event.target.checked ? [...attached, doc.id] : attached.filter((id) => id !== doc.id))} /> {attached.includes(doc.id) ? `مبرز ${attached.indexOf(doc.id) + 1}: ` : ""}{doc.title}</label>
          ))}
        </fieldset>
        <div className="form-actions wide">
          <button className="btn btn-gold" disabled={!main} onClick={() => { const next = `/api/documents/check?mode=filing&main=${main}&attachments=${attached.join(",")}`; if (next === query) void reload(); else setQuery(next); }}><FileCheck2 size={16} /> افحص</button>
          {data && <a className="btn btn-ghost" href={`/print/bundle?ids=${ordered.join(",")}`} target="_blank" rel="noreferrer"><Printer size={16} /> حزمة PDF للمراجعة</a>}
        </div>
      </div>
      {query && (!data ? <Loader error={error} /> : data.notes.length === 0 ? <div className="notice notice-gold"><ClipboardCheck size={16} /> لم تظهر ملاحظات. راجع الحزمة النهائية قبل التقديم.</div> : (
        <ul className="rows">{data.notes.map((note, index) => (
          <li key={index}><button className="plain-btn" onClick={() => setReview(note)}>{note.message}<small>افتح الصفحة {note.page}{note.otherDocId ? ` جنب ما قورنت به` : ""}</small></button><Pill tone={note.severity === "error" ? "bad" : "warn"}>{note.severity === "error" ? "خطأ" : "تنبيه"}</Pill></li>
        ))}</ul>
      ))}
      {review && <SideBySide left={{ id: review.docId, page: review.page }} right={review.otherDocId ? { id: review.otherDocId, page: review.otherPage ?? 1 } : null} onClose={() => setReview(null)} />}
    </Modal>
  );
}

export function DocumentToolsBar({ documents, onChanged }: { documents: Doc[]; onChanged: () => Promise<unknown> }) {
  const user = useUser();
  const [tool, setTool] = useState<"" | "redact" | "compare" | "filing">("");
  const [target, setTarget] = useState<Doc | null>(null);
  const lawyer = user.role !== "SECRETARY";
  if (!documents.length) return null;
  return (
    <div className="doc-tools">
      {lawyer && <button className="btn btn-ghost btn-sm" onClick={() => setTool("redact")}><EyeOff size={15} /> حجب بيانات</button>}
      {documents.length >= 2 && <button className="btn btn-ghost btn-sm" onClick={() => setTool("compare")}><FileSearch size={15} /> مقارنة نسختين</button>}
      <button className="btn btn-ghost btn-sm" onClick={() => setTool("filing")}><FileCheck2 size={15} /> قبل ما تقدّم</button>
      {tool === "redact" && !target && (
        <Modal title="اختر المستند" onClose={() => setTool("")}>
          <ul className="rows">{documents.map((doc) => <li key={doc.id}><button className="plain-btn" onClick={() => setTarget(doc)}>{doc.title}<small>{doc.pageCount} صفحة</small></button></li>)}</ul>
        </Modal>
      )}
      {tool === "redact" && target && <RedactModal document={target} onClose={() => { setTarget(null); setTool(""); }} onDone={onChanged} />}
      {tool === "compare" && <CompareModal documents={documents} onClose={() => setTool("")} />}
      {tool === "filing" && <PreFilingModal documents={documents} onClose={() => setTool("")} />}
    </div>
  );
}

