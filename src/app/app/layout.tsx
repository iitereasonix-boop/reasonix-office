import { AppShell } from "@/components/AppShell";
import { office } from "@/lib/office";

export const metadata = { title: `${office.shortName} | نظام إدارة مكتب المحاماة` };

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
