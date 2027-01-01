import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./tokens.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "NSE F&O Intelligence Research Terminal",
  description: "Open a board or an NSE name, read the session figures, and write a research note.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("desk-theme")==="dark"){document.documentElement.dataset.theme="dark";document.documentElement.classList.add("dark")}if(localStorage.getItem("desk-sidebar")==="collapsed")document.documentElement.dataset.sidebar="collapsed"}catch(e){}`,
          }}
        />
        <style
          dangerouslySetInnerHTML={{
            __html: `html,body{background:var(--background);color-scheme:light}html[data-theme="dark"],html.dark,html[data-theme="dark"] body,html.dark body{background:var(--background);color-scheme:dark}`,
          }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
