"use client";

import { ImagePlus, Lock, Trash2 } from "lucide-react";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { SignaturePreview } from "@/components/EmailComposer";
import { Loader, request, send, useData } from "@/components/ui";
import { officeSignatureLines, signatureLines, type SignatureFields } from "@/lib/signature";

type Own = { signature: (SignatureFields & { includeLogo: boolean }) | null; logo: boolean; defaults: { fullName: string; email: string } };

/** Settings ← My account ← My signature. Only the signed-in person ever loads or saves this. */
export function MySignature() {
  const { data, error, reload } = useData<Own>("/api/profile/signature");
  const [draft, setDraft] = useState<SignatureFields & { includeLogo: boolean }>({ fullName: "", includeLogo: true });
  const [message, setMessage] = useState("");
  const [issue, setIssue] = useState("");
  useEffect(() => {
    if (data) setDraft(data.signature ?? { fullName: data.defaults.fullName, email: data.defaults.email, includeLogo: true });
  }, [data]);
  const set = (key: keyof SignatureFields) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft, [key]: event.target.value });

  async function save(event: FormEvent) {
    event.preventDefault();
    setIssue("");
    setMessage("");
    try {
      await send("/api/profile/signature", "PUT", { fullName: draft.fullName, jobTitle: draft.jobTitle ?? "", phone: draft.phone ?? "", email: draft.email ?? "", extra: draft.extra ?? "", includeLogo: draft.includeLogo });
      setMessage("حُفظ توقيعك، وسيظهر تلقائياً في آخر رسائلك.");
      await reload();
    } catch (problem) { setIssue(problem instanceof Error ? problem.message : "تعذر الحفظ."); }
  }

  return (
    <section className="card card-pad" id="signature">
      <h2>توقيعي الشخصي</h2>
      <p className="form-note"><Lock size={14} /> يراه ويعدّله صاحب الحساب وحده. لا يظهر لأحد في المنصة، ولا حتى للمحامي صاحب المكتب في إعدادات الفريق؛ يراه فقط من تصله رسالتك.</p>
      {!data ? <Loader error={error} retry={reload} /> : (
        <form className="form-grid" onSubmit={save}>
          <label><span>الاسم *</span><input value={draft.fullName} onChange={set("fullName")} required minLength={2} maxLength={120} /></label>
          <label><span>المسمّى الوظيفي</span><input value={draft.jobTitle ?? ""} onChange={set("jobTitle")} maxLength={120} placeholder="محامٍ، سكرتير قانوني..." /></label>
          <label><span>رقم الهاتف</span><input value={draft.phone ?? ""} onChange={set("phone")} type="tel" dir="ltr" /></label>
          <label><span>البريد الإلكتروني</span><input value={draft.email ?? ""} onChange={set("email")} type="email" dir="ltr" /></label>
          <label className="wide"><span>أسطر إضافية (العنوان، اسم المكتب...)</span><textarea value={draft.extra ?? ""} onChange={set("extra")} rows={2} maxLength={500} /></label>
          <label className="check wide"><input type="checkbox" checked={draft.includeLogo} disabled={!data.logo} onChange={(event) => setDraft({ ...draft, includeLogo: event.target.checked })} /> شعار المكتب{data.logo ? "" : " (لم يرفع المكتب شعاراً للبريد بعد)"}</label>
          <div className="wide"><small className="muted">المعاينة كما ستظهر في آخر الرسالة:</small><SignaturePreview lines={signatureLines(draft)} logo={data.logo && draft.includeLogo} /></div>
          {issue && <div className="notice notice-error wide">{issue}</div>}
          {message && <div className="notice notice-gold wide">{message}</div>}
          <div className="form-actions wide">
            {data.signature && <button type="button" className="btn btn-ghost" onClick={async () => { await send("/api/profile/signature", "DELETE"); setMessage("حُذف التوقيع."); await reload(); }}><Trash2 size={15} /> حذف التوقيع</button>}
            <button className="btn btn-gold">حفظ التوقيع</button>
          </div>
        </form>
      )}
    </section>
  );
}

type Settings = { mailHost: string | null; mailPort: number | null; mailUser: string | null; mailFromName: string | null; officeSignature: string | null };

/** The office mailbox (SMTP), its general signature and the logo, for the office owner. */
export function OfficeMail({ settings, connected, logo, reload }: { settings: Settings; connected: boolean; logo: boolean; reload: () => Promise<unknown> }) {
  const [signature, setSignature] = useState(settings.officeSignature ?? "");
  const [issue, setIssue] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [logoKey, setLogoKey] = useState(0);
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setIssue("");
    setMessage("");
    try { await work(); setMessage(done); await reload(); } catch (problem) { setIssue(problem instanceof Error ? problem.message : "تعذر الحفظ."); }
    setBusy(false);
  };

  function saveMailbox(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();
    void run(() => send("/api/office?target=mail", "PATCH", {
      mailHost: text("mailHost"), mailPort: Number(text("mailPort")), mailUser: text("mailUser"), mailFromName: text("mailFromName"),
      ...(text("mailPassword") ? { mailPassword: String(form.get("mailPassword")) } : {}),
    }), "اتصل النظام بخادم البريد وحُفظت الإعدادات.");
  }

  async function uploadLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const form = new FormData();
    form.set("logo", file);
    await run(() => request("/api/office/email-logo", { method: "POST", body: form }), "رُفع شعار البريد.");
    setLogoKey(logoKey + 1);
  }

  return (
    <section className="card card-pad team-card">
      <h2>بريد المكتب</h2>
      <p className="form-note">حساب البريد الذي تُرسل منه رسائل المنصة (مثل info@). الموظف يرسل باسمه عبره والردود تصله على بريده، أو يرسل باسم المكتب فيُستخدم التوقيع العام أدناه دائماً.</p>
      <form className="form-grid" onSubmit={saveMailbox}>
        <label><span>خادم SMTP *</span><input name="mailHost" required dir="ltr" defaultValue={settings.mailHost ?? ""} placeholder="smtp.office365.com" /></label>
        <label><span>المنفذ *</span><select name="mailPort" defaultValue={String(settings.mailPort ?? 587)}>{[587, 465, 25, 2525].map((port) => <option key={port} value={port}>{port}{port === 587 ? " (STARTTLS)" : port === 465 ? " (SSL)" : ""}</option>)}</select></label>
        <label><span>عنوان البريد المشترك *</span><input name="mailUser" required type="email" dir="ltr" defaultValue={settings.mailUser ?? ""} placeholder="info@example.com" /></label>
        <label><span>كلمة المرور{connected ? " (اتركها فارغة للإبقاء على المحفوظة)" : " *"}</span><input name="mailPassword" type="password" dir="ltr" autoComplete="new-password" required={!connected} /></label>
        <label className="wide"><span>الاسم الظاهر عند الإرسال باسم المكتب</span><input name="mailFromName" defaultValue={settings.mailFromName ?? ""} /></label>
        <div className="form-actions wide">
          {connected && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => send("/api/office?target=mail-disconnect", "PATCH"), "فُصل بريد المكتب.")}>فصل البريد</button>}
          <button className="btn btn-gold" disabled={busy}>{busy ? "جارٍ الاتصال..." : connected ? "تحديث الإعدادات" : "ربط البريد"}</button>
        </div>
      </form>
      <hr />
      <div className="form-grid">
        <label className="wide"><span>التوقيع العام للمكتب (للبريد المشترك)</span><textarea rows={4} value={signature} maxLength={1000} onChange={(event) => setSignature(event.target.value)} placeholder={"مكتب ... للمحاماة\nعمّان، الأردن\nهاتف: ..."} /></label>
        <div className="wide"><small className="muted">المعاينة:</small><SignaturePreview key={logoKey} lines={officeSignatureLines(signature)} logo={logo} /></div>
        <div className="form-actions wide">
          <label className="btn btn-ghost"><ImagePlus size={15} /> {logo ? "تغيير شعار البريد" : "رفع شعار للبريد (PNG أو JPG)"}<input type="file" hidden accept="image/png,image/jpeg" onChange={uploadLogo} /></label>
          {logo && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => run(() => send("/api/office/email-logo", "DELETE"), "أُزيل الشعار.")}><Trash2 size={15} /> إزالة الشعار</button>}
          <button type="button" className="btn btn-gold" disabled={busy} onClick={() => run(() => send("/api/office?target=office-signature", "PATCH", { officeSignature: signature }), "حُفظ التوقيع العام.")}>حفظ التوقيع العام</button>
        </div>
      </div>
      {issue && <div className="notice notice-error">{issue}</div>}
      {message && <div className="notice notice-gold">{message}</div>}
    </section>
  );
}
