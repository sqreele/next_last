import type { Metadata } from "next";
import DemoShell from "./DemoShell";
import { DemoProvider } from "./DemoProvider";
import { DemoLanguageProvider } from "./DemoLanguageProvider";

export const metadata: Metadata = { robots: { index: false, follow: true } };

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return <DemoLanguageProvider><DemoProvider><DemoShell>{children}</DemoShell></DemoProvider></DemoLanguageProvider>;
}
