import Script from "next/script";
import { DeskShell } from "../components/desk/DeskShell";

export const dynamic = "force-dynamic";

export default function DeskPage() {
  return (
    <>
      <DeskShell />
      <Script src="/desk.js" strategy="afterInteractive" />
      <Script src="/desk-workspace.js" strategy="afterInteractive" />
    </>
  );
}
