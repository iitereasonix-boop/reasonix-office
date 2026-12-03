"use client";

import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { useUser } from "@/components/AppShell";

/** Downloads the cases sheet (name, number, client, opponent, type, court, next hearing, judge, last update). */
export function ExcelButton({ params = {}, label = "توليد ملف إكسل" }: { params?: Record<string, string | undefined>; label?: string }) {
  const user = useUser();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (user.deniedSections?.includes("excel")) return null;

  async function download() {
    setBusy(true);
    setError("");
    try {
      const query = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => !!entry[1]));
      const response = await fetch(`/api/cases/export?${query}`, { credentials: "same-origin" });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error ?? "تعذر توليد الملف.");
      }
      const name = decodeURIComponent(response.headers.get("Content-Disposition")?.match(/filename\*=UTF-8''([^;]+)/)?.[1] ?? "cases.xlsx");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "تعذر توليد الملف.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="excel-action">
      <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void download()}>
        <FileSpreadsheet size={17} /> {busy ? "يجهّز الملف…" : label}
      </button>
      {error && <small className="excel-error" role="alert">{error}</small>}
    </span>
  );
}
