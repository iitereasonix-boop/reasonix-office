"use client";

import { Printer } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { office } from "@/lib/office";
import { Loader } from "@/components/ui";

/** A printable A4 page: the browser's print dialog saves it as PDF. Prints once the content is ready. */
export function PrintSheet({ title, ready, error, children, autoPrint = true }: { title: string; ready: boolean; error?: string; children?: ReactNode; autoPrint?: boolean }) {
  useEffect(() => {
    if (!ready) return;
    document.title = title;
    if (autoPrint) { const timer = window.setTimeout(() => window.print(), 400); return () => window.clearTimeout(timer); }
  }, [ready, title, autoPrint]);
  return (
    <main className="print-sheet" dir="rtl">
      <div className="print-bar no-print"><button className="btn btn-gold" onClick={() => window.print()}><Printer size={16} /> طباعة أو حفظ PDF</button></div>
      <header className="print-head"><b>{office.name}</b>{office.address && <small>{office.address}</small>}{office.phone && <small dir="ltr">{office.phone}</small>}</header>
      {ready ? children : <Loader error={error} />}
    </main>
  );
}
