"use client";

import { CalendarDays, Download, FileText, Lock, LockOpen, ShieldCheck, Trash2, WifiOff } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Brand } from "@/components/brand";
import { todayInput } from "@/components/workflow-labels";
import { ApiError, formatDateTime, formatTime, Modal, request, send } from "@/components/ui";
import { deriveKey, liveVault, MAX_ATTEMPTS, seal, sealJson, unseal, unsealJson, wipeVault, writeVault, type Vault, type VaultFile, type VaultIndex } from "@/lib/court-vault";

type Day = {
  date: string;
  hearings: {
    id: string; startsAt: string; purpose: string | null; courtroom: string | null; judge: string | null;
    legalCase: { id: string; caseNumber: string; title: string; mojCourt: string | null; courtCity: string | null; opposingParties: string[]; summary: string | null; client: { name: string; phone: string }; documents: { id: string; title: string; pageCount: number; mimeType: string; size: number }[] };
  }[];
};

const HOURS = [[12, "12 ساعة"], [24, "يوم واحد"], [48, "يومان"], [72, "3 أيام"]] as const;

/** Court mode: prepare the day's papers while online, then read them in court without a connection. */
export default function CourtPage() {
  const [vault, setVault] = useState<Vault | null | undefined>(undefined);
  const [opened, setOpened] = useState<{ index: VaultIndex; key: CryptoKey } | null>(null);
  const refresh = useCallback(async () => setVault(await liveVault().catch(() => null)), []);
  useEffect(() => { void refresh(); }, [refresh]);
  // Lock and wipe on expiry even while the page stays open.
  useEffect(() => {
    if (!vault) return;
    const timer = window.setTimeout(async () => { await wipeVault(); setOpened(null); await refresh(); }, Math.max(vault.expiresAt - Date.now(), 0));
    return () => window.clearTimeout(timer);
  }, [vault, refresh]);

  return (
    <main className="court-mode">
      <header className="portal-head"><Brand subtitle="وضع المحكمة" size={46} /><a className="btn btn-ghost btn-sm" href="/app">النظام</a></header>
      {vault === undefined ? <span className="spinner" /> : opened && vault ? (
        <Reader index={opened.index} vault={vault} cryptoKey={opened.key} onLock={() => setOpened(null)} onWipe={async () => { await wipeVault(); setOpened(null); await refresh(); }} />
      ) : vault ? (
        <Unlock vault={vault} onOpen={setOpened} onChanged={refresh} />
      ) : (
        <Prepare onSaved={refresh} />
      )}
    </main>
  );
}

function Prepare({ onSaved }: { onSaved: () => Promise<unknown> }) {
  const [date, setDate] = useState(todayInput());
  const [day, setDay] = useState<Day | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [signedOut, setSignedOut] = useState(false);
  const [progress, setProgress] = useState("");

  useEffect(() => {
    let live = true;
    setDay(null);
    setError("");
    request<Day>(`/api/court?date=${date}`)
      .then((body) => { if (!live) return; setDay(body); setChosen(body.hearings.flatMap((hearing) => hearing.legalCase.documents.slice(0, 5).map((doc) => doc.id))); })
      .catch((issue) => { if (!live) return; if (issue instanceof ApiError && issue.status === 401) setSignedOut(true); else setError(navigator.onLine ? (issue instanceof Error ? issue.message : "تعذر التحميل.") : "لا يوجد اتصال. جهّز ملفات المحكمة وأنت متصل."); });
    return () => { live = false; };
  }, [date]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!day) return;
    const form = new FormData(event.currentTarget);
    const pin = String(form.get("pin") ?? "");
    if (pin !== String(form.get("confirm") ?? "")) { setError("الرمزان غير متطابقين."); return; }
    const hours = Number(form.get("hours") ?? 24);
    setError("");
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      setProgress("تجهيز المفتاح...");
      const key = await deriveKey(pin, salt);
      const docs = day.hearings.flatMap((hearing) => hearing.legalCase.documents).filter((doc, at, all) => chosen.includes(doc.id) && all.findIndex((other) => other.id === doc.id) === at);
      const files: VaultFile[] = [];
      const pages: VaultIndex["pages"] = {};
      for (const [at, doc] of docs.entries()) {
        setProgress(`تنزيل وتشفير ${at + 1} من ${docs.length}: ${doc.title}`);
        const response = await fetch(`/api/documents/file?id=${doc.id}`);
        if (!response.ok) throw new Error(`تعذر تنزيل «${doc.title}».`);
        const text = await request<{ document: { fileName: string; pages: { page: number; text: string }[] } }>(`/api/documents?id=${doc.id}`);
        pages[doc.id] = text.document.pages;
        files.push({ id: doc.id, title: doc.title, mimeType: doc.mimeType, fileName: text.document.fileName, sealed: await seal(key, await response.arrayBuffer()) });
      }
      const index: VaultIndex = {
        date: day.date,
        pages,
        hearings: day.hearings.map((hearing) => ({
          id: hearing.id, startsAt: hearing.startsAt, purpose: hearing.purpose, courtroom: hearing.courtroom, judge: hearing.judge,
          caseNumber: hearing.legalCase.caseNumber, title: hearing.legalCase.title, court: hearing.legalCase.mojCourt ?? hearing.legalCase.courtCity,
          client: hearing.legalCase.client.name, phone: hearing.legalCase.client.phone, opposing: hearing.legalCase.opposingParties, summary: hearing.legalCase.summary,
          documentIds: hearing.legalCase.documents.map((doc) => doc.id).filter((id) => chosen.includes(id)),
        })),
      };
      const now = Date.now();
      await writeVault({ salt: [...salt], createdAt: now, expiresAt: now + hours * 3_600_000, attempts: 0, index: await sealJson(key, index), files });
      await send("/api/court", "POST", { documentIds: docs.map((doc) => doc.id), hearings: day.hearings.length, days: Math.max(1, Math.ceil(hours / 24)) }).catch(() => undefined);
      setProgress("");
      await onSaved();
    } catch (issue) {
      setProgress("");
      setError(issue instanceof Error ? issue.message : "تعذر التجهيز.");
    }
  }

  if (signedOut) return <section className="card card-pad"><h1>سجّل الدخول أولاً</h1><p className="muted">تجهيز ملفات المحكمة يحتاج حسابك في النظام.</p><a className="btn btn-gold" href="/login">تسجيل الدخول</a></section>;
  return (
    <form className="card card-pad form-grid" onSubmit={save}>
      <h1 className="wide"><WifiOff size={20} /> جهّز ملفات المحكمة للعمل دون إنترنت</h1>
      <p className="form-note wide">اختر اليوم والمستندات، فتُنزَّل وتُشفَّر على هذا الجهاز برمز تختاره، وتُحذف تلقائياً بعد المدة المحددة. افتح هذه الصفحة مرة وأنت متصل لتعمل لاحقاً دون اتصال.</p>
      <label><span>اليوم</span><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <label><span>مدة الحفظ</span><select name="hours" defaultValue="24">{HOURS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <div className="wide">
        {!day ? (error ? <div className="notice notice-error">{error}</div> : <span className="spinner" />) : day.hearings.length === 0 ? <p className="muted">لا جلسات في هذا اليوم.</p> : day.hearings.map((hearing) => (
          <fieldset key={hearing.id} className="doc-checks">
            <legend><CalendarDays size={14} /> {formatTime(hearing.startsAt)} · {hearing.legalCase.caseNumber} — {hearing.legalCase.client.name}</legend>
            {hearing.legalCase.documents.length === 0 ? <small className="muted">لا مستندات.</small> : hearing.legalCase.documents.map((doc) => (
              <label key={doc.id} className="check"><input type="checkbox" checked={chosen.includes(doc.id)} onChange={(event) => setChosen(event.target.checked ? [...chosen, doc.id] : chosen.filter((id) => id !== doc.id))} /> {doc.title} <small className="muted">({Math.ceil(doc.size / 1024)} ك.ب)</small></label>
            ))}
          </fieldset>
        ))}
      </div>
      <label><span>رمز الفتح (6 أرقام على الأقل)</span><input name="pin" type="password" inputMode="numeric" minLength={6} required autoComplete="new-password" /></label>
      <label><span>أعد الرمز</span><input name="confirm" type="password" inputMode="numeric" minLength={6} required autoComplete="new-password" /></label>
      {day && error && <div className="notice notice-error wide">{error}</div>}
      {progress && <div className="notice notice-gold wide">{progress}</div>}
      <div className="form-actions wide"><button className="btn btn-gold" disabled={!day || Boolean(progress) || !day.hearings.length}><Lock size={16} /> تشفير وحفظ على الجهاز</button></div>
      <small className="wide muted"><ShieldCheck size={14} /> تُشفَّر الملفات بـ AES-256 بمفتاح مشتق من رمزك، ولا يُحفظ الرمز. بعد {MAX_ATTEMPTS} محاولات خاطئة تُحذف الملفات.</small>
    </form>
  );
}

function Unlock({ vault, onOpen, onChanged }: { vault: Vault; onOpen: (value: { index: VaultIndex; key: CryptoKey }) => void; onChanged: () => Promise<unknown> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const key = await deriveKey(String(new FormData(event.currentTarget).get("pin") ?? ""), new Uint8Array(vault.salt));
    try {
      const index = await unsealJson<VaultIndex>(key, vault.index);
      if (vault.attempts) await writeVault({ ...vault, attempts: 0 });
      onOpen({ index, key });
    } catch {
      const attempts = vault.attempts + 1;
      if (attempts >= MAX_ATTEMPTS) { await wipeVault(); setError("حُذفت الملفات بعد محاولات خاطئة متكررة."); }
      else { await writeVault({ ...vault, attempts }); setError(`رمز غير صحيح. بقي ${MAX_ATTEMPTS - attempts} محاولات قبل الحذف.`); }
      await onChanged();
    }
    setBusy(false);
  }
  return (
    <form className="card card-pad form-grid" onSubmit={unlock}>
      <h1 className="wide"><Lock size={20} /> ملفات المحكمة محفوظة على هذا الجهاز</h1>
      <p className="form-note wide">تُحذف تلقائياً في {formatDateTime(new Date(vault.expiresAt))}. {vault.files.length} مستند.</p>
      <label className="wide"><span>رمز الفتح</span><input name="pin" type="password" inputMode="numeric" required autoFocus autoComplete="off" /></label>
      {error && <div className="notice notice-error wide">{error}</div>}
      <div className="form-actions wide">
        <button type="button" className="btn btn-ghost" onClick={async () => { await wipeVault(); await onChanged(); }}><Trash2 size={16} /> حذف الآن</button>
        <button className="btn btn-gold" disabled={busy}><LockOpen size={16} /> {busy ? "جارٍ الفتح..." : "فتح"}</button>
      </div>
    </form>
  );
}

function Reader({ index, vault, cryptoKey, onLock, onWipe }: { index: VaultIndex; vault: Vault; cryptoKey: CryptoKey; onLock: () => void; onWipe: () => Promise<unknown> }) {
  const [reading, setReading] = useState<{ id: string; title: string } | null>(null);
  const files = new Map(vault.files.map((file) => [file.id, file]));
  async function openFile(file: VaultFile) {
    const url = URL.createObjectURL(new Blob([await unseal(cryptoKey, file.sealed)], { type: file.mimeType }));
    const link = document.createElement("a");
    link.href = url;
    link.download = file.fileName;
    if (file.mimeType === "application/pdf" || file.mimeType.startsWith("image/")) { link.removeAttribute("download"); link.target = "_blank"; }
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return (
    <>
      <div className="doc-tools"><b>جلسات {index.date.replaceAll("-", "/")}</b><span className="muted">· تُحذف {formatDateTime(new Date(vault.expiresAt))}</span>
        <button className="btn btn-ghost btn-sm" onClick={onLock}><Lock size={14} /> قفل</button>
        <button className="btn btn-ghost btn-sm" onClick={onWipe}><Trash2 size={14} /> حذف الملفات</button>
      </div>
      {index.hearings.map((hearing) => (
        <section key={hearing.id} className="card card-pad">
          <div className="wa-head"><b>{formatTime(hearing.startsAt)} · القضية {hearing.caseNumber}</b>{hearing.courtroom && <span className="muted">قاعة {hearing.courtroom}</span>}</div>
          <p>{hearing.title}<br /><small className="muted">{hearing.court ?? ""}{hearing.judge ? ` · القاضي ${hearing.judge}` : ""} · الموكل {hearing.client} <span dir="ltr">{hearing.phone}</span>{hearing.opposing.length ? ` · الخصم ${hearing.opposing.join("، ")}` : ""}</small></p>
          {hearing.purpose && <p><b>الغرض:</b> {hearing.purpose}</p>}
          {hearing.summary && <p className="fact-note">{hearing.summary}</p>}
          <ul className="rows">{hearing.documentIds.map((id) => files.get(id)).filter((file): file is VaultFile => Boolean(file)).map((file) => (
            <li key={file.id}><span>{file.title}</span><span className="row-actions">
              {index.pages[file.id]?.length ? <button className="btn btn-ghost btn-sm" onClick={() => setReading({ id: file.id, title: file.title })}><FileText size={14} /> قراءة</button> : null}
              <button className="btn btn-ghost btn-sm" onClick={() => openFile(file)}><Download size={14} /> الملف</button>
            </span></li>
          ))}</ul>
        </section>
      ))}
      {reading && (
        <Modal title={reading.title} onClose={() => setReading(null)} wide>
          <div className="viewer-page">{(index.pages[reading.id] ?? []).map((page) => <section key={page.page}><h3>صفحة {page.page}</h3><p>{page.text}</p></section>)}</div>
        </Modal>
      )}
    </>
  );
}
