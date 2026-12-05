"use client";

import { SentEmails } from "@/components/EmailComposer";
import { PageHead } from "@/components/ui";

export default function MailPage() {
  return (
    <>
      <PageHead title="البريد الإلكتروني" subtitle="رسائل البريد المرسلة من المنصة. يظهر توقيعك تلقائياً في آخر كل رسالة، ويمكنك إزالته من أي رسالة قبل الإرسال." />
      <SentEmails />
    </>
  );
}
