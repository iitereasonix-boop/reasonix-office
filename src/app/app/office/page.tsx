"use client";

import { ArrowLeftRight, Mail, BarChart3, CalendarClock, FileClock, FolderKanban, Gauge, Landmark, MailCheck, Merge, Newspaper, PlaneTakeoff, Send, Stamp, UserRoundCheck } from "lucide-react";
import Link from "next/link";
import { useUser } from "@/components/AppShell";
import { PageHead } from "@/components/ui";

/** One place for the office's day-to-day registers, so the side menu stays short. */
export default function OfficeHub() {
  const user = useUser();
  const senior = user.role === "SENIOR_LAWYER";
  const office = senior || user.role === "SECRETARY";
  const tiles = [
    { href: "/app/mail", icon: Mail, title: "البريد الإلكتروني", hint: "رسائل البريد المرسلة من المنصة، وكتابة رسالة جديدة بتوقيعك أو من بريد المكتب." },
    { href: "/app/court-changes", icon: Newspaper, title: "تحديثات المحكمة", hint: "ارفع إشعار المحكمة، فيطابق القضية ويعرض الموعد القديم والجديد للاعتماد." },
    { href: "/app/filings", icon: Landmark, title: "الإيداعات", hint: "كل مذكرة أو طلب: جاهز أم أودع، رقم الوارد والإيصال." },
    { href: "/app/service", icon: MailCheck, title: "التبليغات", hint: "من تبلّغ ومن يحتاج متابعة، بكل محاولة وإثباتها." },
    { href: "/app/originals", icon: Stamp, title: "عهدة الأصول", hint: "الوكالات والعقود والشيكات الأصلية: أين هي ومع من." },
    { href: "/app/expiries", icon: CalendarClock, title: "انتهاء الوثائق", hint: "الوكالات والتفويضات والهويات قبل انتهائها، مع المسؤول." },
    { href: "/app/correspondents", icon: UserRoundCheck, title: "المحامون المراسلون", hint: "تكليفات خارج المحافظة ونتائجها ومصاريفها." },
    { href: "/app/hearings/clashes", icon: ArrowLeftRight, title: "تعارض الجلسات", hint: "جلستان لنفس المحامي في محكمتين متقاربتين، واطلب زميلاً بديلاً." },
    ...(office ? [
      { href: "/app/groups", icon: FolderKanban, title: "الملفات الجماعية", hint: "مطالبات متشابهة لموكل واحد، بتحديث ومراسلة جماعية." },
      { href: "/app/workload", icon: Gauge, title: "ضغط العمل", hint: "جلسات ومهام ومواعيد كل محامٍ للأسبوعين القادمين." },
      { href: "/app/client-reports", icon: Send, title: "تقارير الشركات الشهرية", hint: "ما تغيّر والخطوات القادمة والقرارات المطلوبة، بعد اعتماد المحامي." },
      { href: "/app/clients/duplicates", icon: Merge, title: "دمج الأطراف المكررة", hint: "سجلات لنفس الشخص بأسماء مختلفة، مع حفظ الأسماء البديلة." },
    ] : []),
    ...(senior ? [
      { href: "/app/handover", icon: PlaneTakeoff, title: "تسليم الملفات", hint: "عند إجازة موظف أو مغادرته: كل ملفاته ومهامه لزميل بخطوة واحدة." },
      { href: "/app/profitability", icon: BarChart3, title: "الربحية", hint: "الأتعاب المحصلة لكل ساعة عمل، والقضايا التي تجاوزت التقدير." },
    ] : [
      { href: "/app/handover", icon: PlaneTakeoff, title: "ما سُلّم إليّ", hint: "الملفات والمهام المحولة إليك من زميل، وتأكيد استلامها." },
    ]),
    { href: "/court", icon: FileClock, title: "وضع المحكمة", hint: "جلسات اليوم ومستنداتها محفوظة مشفرة على جهازك للعمل دون إنترنت." },
  ];
  return (
    <>
      <PageHead title="أعمال المكتب" subtitle="السجلات اليومية للمكتب في مكان واحد." />
      <div className="hub-grid">
        {tiles.map(({ href, icon: Icon, title, hint }) => (
          href === "/court" ? <a key={href} href={href} className="card hub-tile"><Icon size={22} /><b>{title}</b><small>{hint}</small></a> : <Link key={href} href={href} className="card hub-tile"><Icon size={22} /><b>{title}</b><small>{hint}</small></Link>
        ))}
      </div>
    </>
  );
}
