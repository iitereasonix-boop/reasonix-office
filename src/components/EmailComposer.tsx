"use client";

import { Mail, Plus, Send, X } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Empty, formatDateTime, Loader, Modal, Pill, send, useData } from "@/components/ui";
import { officeSignatureLines, signatureLines, signatureText, type SignatureFields } from "@/lib/signature";

type Meta = { configured: boolean; sharedAddress: string | null; sharedName: string; officeSignature: string | null; logo: boolean };
type Own = { signature: (SignatureFields & { includeLogo: boolean }) | null; logo: boolean };

const splitAddresses = (value: string) => value.split(/[,;،\s]+/).map((item) => item.trim()).filter(Boolean);

/** The signature as it will sit under the message: the same lines the server puts in the email. */
export function SignaturePreview({ lines, logo }: { lines: string[]; logo: boolean }) {
  if (!lines.length) return null;
  return (
    <div className="signature-preview">
      {/* eslint-disable-next-line @next/next/no-img-element -- a private, uncached API image */}
      {logo && <img src="/api/office/email-logo" alt="شعار المكتب" />}
      <div>{lines.map((line, index) => (index === 0 ? <b key={index}>{line}</b> : <span key={index}>{line}</span>))}</div>
    </div>
  );
}

export function EmailComposer({ caseId, defaultTo = "", defaultSubject = "", onClose, onSent }: { caseId?: string; defaultTo?: string; defaultSubject?: string; onClose: () => void; onSent?: () => Promise<unknown> }) {
  const { data: meta, error } = useData<Meta>("/api/email?meta=1");
  const { data: own } = useData<Own>("/api/profile/signature");
  const [mailbox, setMailbox] = useState<"PERSONAL" | "SHARED">("PERSONAL");
  const [withSignature, setWithSignature] = useState(true);
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const shared = mailbox === "SHARED";
  const lines = shared ? officeSignatureLines(meta?.officeSignature) : own?.signature ? signatureLines(own.signature) : [];
  const logo = Boolean(meta?.logo) && (shared || Boolean(own?.signature?.includeLogo));

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const to = splitAddresses(String(form.get("to") ?? ""));
    const cc = splitAddresses(String(form.get("cc") ?? ""));
    const subject = String(form.get("subject") ?? "").trim();
    const body = String(form.get("body") ?? "");
    if (!meta?.configured) {
      // No office mailbox yet: hand the draft, signature included, to the device's mail program.
      const text = `${body.trim()}${withSignature ? signatureText(lines) : ""}`;
      window.location.href = `mailto:${to.join(",")}?${new URLSearchParams({ ...(cc.length ? { cc: cc.join(",") } : {}), subject, body: text }).toString().replace(/\+/g, "%20")}`;
      return;
    }
    setBusy(true);
    setIssue("");
    try {
      await send("/api/email", "POST", { caseId, to, cc, subject, body, mailbox, includeSignature: withSignature });
      setDone(true);
      await onSent?.();
    } catch (problem) {
      setIssue(problem instanceof Error ? problem.message : "تعذر الإرسال.");
    }
    setBusy(false);
  }

  if (done) {
    return (
      <Modal title="أُرسلت الرسالة" onClose={onClose}>
        <p className="confirm-body">وصلت الرسالة إلى خادم البريد{withSignature && lines.length ? " ومعها التوقيع" : ""}.</p>
        <div className="form-actions"><button className="btn btn-gold" onClick={onClose}>تم</button></div>
      </Modal>
    );
  }
  return (
    <Modal title="رسالة بريد إلكتروني" onClose={onClose} wide>
      {!meta ? <Loader error={error} /> : (
        <form className="form-grid" onSubmit={submit}>
          {!meta.configured && <div className="notice notice-gold wide">لم يُربط بريد المكتب بعد، فستُفتح الرسالة مع التوقيع في برنامج البريد على جهازك. يربطه المحامي صاحب المكتب من الإعدادات ← بريد المكتب.</div>}
          <label className="wide"><span>من</span>
            <select value={mailbox} onChange={(event) => { setMailbox(event.target.value as "PERSONAL" | "SHARED"); setWithSignature(true); }}>
              <option value="PERSONAL">باسمي{meta.sharedAddress ? ` (عبر ${meta.sharedAddress}، والردود تصل إلى بريدي)` : ""}</option>
              {meta.sharedAddress && <option value="SHARED">بريد المكتب المشترك: {meta.sharedName} &lt;{meta.sharedAddress}&gt;</option>}
            </select>
          </label>
          <label className="wide"><span>إلى *</span><input name="to" required dir="ltr" defaultValue={defaultTo} placeholder="client@example.com" /></label>
          <label className="wide"><span>نسخة إلى</span><input name="cc" dir="ltr" /></label>
          <label className="wide"><span>الموضوع *</span><input name="subject" required maxLength={200} defaultValue={defaultSubject} /></label>
          <label className="wide"><span>الرسالة *</span><textarea name="body" required rows={10} /></label>
          <div className="wide signature-slot">
            {withSignature && lines.length > 0 ? (
              <>
                <div className="signature-head"><small className="muted">{shared ? "توقيع المكتب العام (يُستخدم دائماً مع البريد المشترك، ولا يُضاف توقيع شخصي)" : "توقيعك"}</small>
                  <button type="button" className="link-btn" onClick={() => setWithSignature(false)}><X size={14} /> إزالة التوقيع من هذه الرسالة</button></div>
                <SignaturePreview lines={lines} logo={logo} />
              </>
            ) : withSignature ? (
              <small className="muted">{shared ? "لا يوجد توقيع عام للمكتب بعد. يضيفه المحامي صاحب المكتب من الإعدادات ← بريد المكتب." : <>لم تضف توقيعك بعد. <Link className="link-btn" href="/app/settings#signature">أضفه من الإعدادات ← حسابي</Link></>}</small>
            ) : (
              <button type="button" className="link-btn" onClick={() => setWithSignature(true)}><Plus size={14} /> إعادة التوقيع</button>
            )}
          </div>
          {issue && <div className="notice notice-error wide">{issue}</div>}
          <div className="form-actions wide">
            <button type="button" className="btn btn-ghost" onClick={onClose}>إلغاء</button>
            <button className="btn btn-gold" disabled={busy}><Send size={16} /> {busy ? "جارٍ الإرسال..." : meta.configured ? "إرسال" : "فتح في برنامج البريد"}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

type Sent = { id: string; to: string[]; subject: string; body: string; mailbox: string; status: string; error: string | null; createdAt: string; sentByName: string; legalCase: { id: string; caseNumber: string } | null };

/** Sent mail, without signatures: those stay private to their owners. */
export function SentEmails({ caseId, compact }: { caseId?: string; compact?: boolean }) {
  const { data, error, reload } = useData<{ emails: Sent[] }>(`/api/email${caseId ? `?caseId=${caseId}` : ""}`);
  const [composing, setComposing] = useState(false);
  const [open, setOpen] = useState<Sent | null>(null);
  return (
    <section className="card">
      <header className="card-head"><h2><Mail size={18} /> البريد الإلكتروني</h2><button className="link-btn" onClick={() => setComposing(true)}><Send size={15} /> رسالة جديدة</button></header>
      {!data ? <Loader error={error} retry={reload} /> : data.emails.length === 0 ? <Empty title="لم تُرسل رسائل بريد" /> : (
        <ul className="rows">{data.emails.slice(0, compact ? 8 : 200).map((item) => (
          <li key={item.id}>
            <button className="plain-btn" onClick={() => setOpen(item)}>{item.subject}<small dir="auto">إلى {item.to.join("، ")} · {item.sentByName} · {formatDateTime(item.createdAt)}{!caseId && item.legalCase ? ` · ${item.legalCase.caseNumber}` : ""}</small></button>
            <Pill tone={item.status === "SENT" ? "good" : "bad"}>{item.status === "SENT" ? (item.mailbox === "SHARED" ? "أُرسلت من بريد المكتب" : "أُرسلت") : "فشلت"}</Pill>
          </li>
        ))}</ul>
      )}
      {composing && <EmailComposer caseId={caseId} onClose={() => setComposing(false)} onSent={reload} />}
      {open && (
        <Modal title={open.subject} onClose={() => setOpen(null)} wide>
          <p className="form-note" dir="auto">إلى {open.to.join("، ")} · {open.sentByName} · {formatDateTime(open.createdAt)}</p>
          <div className="viewer-page">{open.body}</div>
          {open.error && <div className="notice notice-error">{open.error}</div>}
          {!compact && open.legalCase && <Link className="link-btn" href={`/app/cases/${open.legalCase.id}`}>القضية {open.legalCase.caseNumber}</Link>}
        </Modal>
      )}
    </section>
  );
}
