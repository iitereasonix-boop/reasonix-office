"use client";

import { Merge } from "lucide-react";
import { useState } from "react";
import { Confirm, Empty, formatDate, Loader, PageHead, Pill, send, useData } from "@/components/ui";

type Party = { id: string; name: string; phone: string; aliases: string[]; address: string | null; createdAt: string; _count: { cases: number; messages: number } };
type Pair = { a: Party; b: Party; score: number; reason: string };

export default function DuplicatesPage() {
  const { data, error, reload } = useData<{ pairs: Pair[] }>("/api/clients/merge");
  const [merging, setMerging] = useState<{ keep: Party; merge: Party } | null>(null);
  const [done, setDone] = useState("");
  const card = (party: Party) => <span>{party.name}<small dir="auto">{party.phone} · {party._count.cases} قضية · {party._count.messages} رسالة · أُضيف {formatDate(party.createdAt)}{party.aliases.length ? ` · يُعرف أيضاً: ${party.aliases.join("، ")}` : ""}</small></span>;
  return (
    <>
      <PageHead title="دمج الأطراف المكررة" subtitle="سجلات تبدو لنفس الشخص أو الشركة. عند الدمج تنتقل القضايا والرسائل إلى السجل المُبقى، ويُحفظ الاسم الآخر كاسم بديل يظهر في البحث وفحص التعارض." />
      {done && <div className="notice notice-gold">{done}</div>}
      {!data ? <Loader error={error} retry={reload} /> : data.pairs.length === 0 ? <Empty title="لا تكرارات ظاهرة" /> : (
        <ul className="rows card">{data.pairs.map((pair) => (
          <li key={`${pair.a.id}-${pair.b.id}`} className="estate-asset">
            <div className="closing-list">{card(pair.a)}{card(pair.b)}<Pill tone="warn">{pair.reason}</Pill></div>
            <span className="row-actions">
              <button className="btn btn-ghost btn-sm" onClick={() => setMerging({ keep: pair.a, merge: pair.b })}><Merge size={14} /> أبقِ الأول</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setMerging({ keep: pair.b, merge: pair.a })}><Merge size={14} /> أبقِ الثاني</button>
            </span>
          </li>
        ))}</ul>
      )}
      {merging && (
        <Confirm
          title="دمج السجلين"
          body={`تنتقل قضايا «${merging.merge.name}» ورسائله إلى «${merging.keep.name}»، ويُحفظ «${merging.merge.name}» اسماً بديلاً. لا يمكن التراجع تلقائياً.`}
          action="دمج"
          danger
          onClose={() => setMerging(null)}
          onConfirm={async () => { await send("/api/clients/merge", "POST", { keepId: merging.keep.id, mergeId: merging.merge.id }); setDone(`دُمج «${merging.merge.name}» في «${merging.keep.name}».`); await reload(); }}
        />
      )}
    </>
  );
}
