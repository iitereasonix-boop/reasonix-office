"use client";

import { CalendarDays, Check, FileText, Handshake, LogOut, ShieldCheck, X } from "lucide-react";
import { approvalStatuses } from "@/components/workflow-labels";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Brand } from "@/components/brand";
import { ApiError, caseStatuses, caseTypes, courts, formatDate, formatDateTime, money, Pill, request, send } from "@/components/ui";

type Approval = { id: string; kind: string; title: string; body: string; amount: string | null; status: string; responseNote: string | null; respondedAt: string | null; createdAt: string; legalCase: { caseNumber: string } };
type Report = { id: string; month: string; title: string; body: string; sharedAt: string | null };
type Portal = { approvals: Approval[]; reports: Report[]; name: string; cases: { id: string; caseNumber: string; title: string; status: string; type: string; court: string; courtCity: string | null; hearings: { id: string; startsAt: string; purpose: string | null; courtroom: string | null }[] }[] };

export default function PortalPage() {
  const [data, setData] = useState<Portal | null>(null);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await request<Portal>("/api/portal"));
    } catch (issue) {
      if (!(issue instanceof ApiError) || (issue.status !== 401 && issue.status !== 403)) setError("تعذر تحميل البيانات.");
    } finally {
      setReady(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function requestCode(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const body = await send<{ message: string }>("/api/portal/otp", "POST", { phone });
      setMessage(body.message);
      setSent(true);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "تعذر إرسال الرمز.");
    }
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      await send("/api/portal/otp", "PUT", { phone, code: new FormData(event.currentTarget).get("code") });
      await load();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "تعذر التحقق.");
    }
  }

  async function logout() {
    await send("/api/auth/logout", "POST");
    setData(null);
    setSent(false);
  }

  if (!ready) return <main className="login"><span className="spinner" /></main>;
  if (data) {
    return (
      <main className="portal">
        <header className="portal-head"><Brand subtitle="بوابة العملاء" size={46} /><button className="btn btn-ghost btn-sm" onClick={logout}><LogOut size={15} /> خروج</button></header>
        <h1>أهلاً {data.name}</h1>
        {data.approvals.filter((item) => item.status === "PENDING").map((item) => <ApprovalCard key={item.id} item={item} onDone={load} />)}
        {data.cases.length === 0 && <p className="muted">لا توجد قضايا مرتبطة برقمك.</p>}
        {data.cases.map((item) => (
          <section className="card card-pad" key={item.id}>
            <div className="wa-head"><b>القضية {item.caseNumber}</b><Pill tone="info">{caseStatuses[item.status]}</Pill></div>
            <p className="muted">{caseTypes[item.type]} · {courts[item.court]}{item.courtCity ? ` ${item.courtCity}` : ""}</p>
            <h2><CalendarDays size={17} /> الجلسات</h2>
            {item.hearings.length === 0 ? <p className="muted">لا توجد جلسات مسجلة.</p> : (
              <ul className="rows">{item.hearings.map((hearing) => <li key={hearing.id}><span>{formatDateTime(hearing.startsAt)}<small>{[hearing.purpose, hearing.courtroom].filter(Boolean).join(" · ")}</small></span></li>)}</ul>
            )}
          </section>
        ))}
        {data.approvals.some((item) => item.status !== "PENDING") && (
          <section className="card card-pad">
            <h2><Handshake size={17} /> طلبات سابقة</h2>
            <ul className="rows">{data.approvals.filter((item) => item.status !== "PENDING").map((item) => <li key={item.id}><span>{item.title}<small>القضية {item.legalCase.caseNumber}{item.respondedAt ? ` · ${formatDateTime(item.respondedAt)}` : ""}</small></span><Pill tone={item.status === "APPROVED" ? "good" : item.status === "REJECTED" ? "bad" : "neutral"}>{approvalStatuses[item.status]}</Pill></li>)}</ul>
          </section>
        )}
        {data.reports.length > 0 && (
          <section className="card card-pad">
            <h2><FileText size={17} /> التقارير الشهرية</h2>
            {data.reports.map((report) => <details key={report.id} className="handover-log"><summary><b>{report.title}</b>{report.sharedAt ? ` · ${formatDate(report.sharedAt)}` : ""}</summary><div className="viewer-page">{report.body}</div></details>)}
          </section>
        )}
      </main>
    );
  }
  return (
    <main className="login">
      {sent ? (
        <form className="login-card" onSubmit={verify}>
          <Link href="/" className="login-brand"><Brand subtitle="بوابة العملاء" size={58} /></Link>
          <h1>أدخل الرمز</h1>
          <p className="muted">{message}</p>
          <label><span>رمز التحقق</span><input name="code" inputMode="numeric" maxLength={6} required dir="ltr" autoComplete="one-time-code" /></label>
          {error && <div className="notice notice-error">{error}</div>}
          <button className="btn btn-gold btn-lg">دخول</button>
        </form>
      ) : (
        <form className="login-card" onSubmit={requestCode}>
          <Link href="/" className="login-brand"><Brand subtitle="بوابة العملاء" size={58} /></Link>
          <h1>تابع قضيتك</h1>
          <label><span>رقم الهاتف المسجل لدى المكتب</span><input value={phone} onChange={(event) => setPhone(event.target.value)} type="tel" required dir="ltr" placeholder="+962 7X XXX XXXX" /></label>
          {error && <div className="notice notice-error">{error}</div>}
          <button className="btn btn-gold btn-lg">إرسال الرمز</button>
          <small><ShieldCheck size={15} /> تعرض البوابة حالة القضية وجلساتها وطلبات الموافقة والتقارير</small>
        </form>
      )}
    </main>
  );
}

function ApprovalCard({ item, onDone }: { item: Approval; onDone: () => Promise<unknown> }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function answer(approve: boolean) {
    setBusy(true);
    setError("");
    try {
      await send("/api/portal/approvals", "PATCH", { id: item.id, approve, note: note.trim() || undefined });
      await onDone();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "تعذر إرسال الرد.");
      setBusy(false);
    }
  }
  return (
    <section className="card card-pad approval-card">
      <div className="wa-head"><b><Handshake size={17} /> مطلوب موافقتك: {item.title}</b><Pill tone="warn">القضية {item.legalCase.caseNumber}</Pill></div>
      {item.amount && <p><b>المبلغ: {money(item.amount)}</b></p>}
      <div className="viewer-page">{item.body}</div>
      <label><span>ملاحظة للمكتب (اختياري)</span><textarea rows={2} value={note} onChange={(event) => setNote(event.target.value)} /></label>
      {error && <div className="notice notice-error">{error}</div>}
      <div className="form-actions">
        <button className="btn btn-ghost" disabled={busy} onClick={() => answer(false)}><X size={16} /> أرفض</button>
        <button className="btn btn-gold" disabled={busy} onClick={() => answer(true)}><Check size={16} /> أوافق</button>
      </div>
      <small className="muted">يُحفظ ردك وتاريخه مع النص أعلاه كما هو في ملف القضية.</small>
    </section>
  );
}
