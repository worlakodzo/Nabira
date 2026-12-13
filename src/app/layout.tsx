import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/world";

export const metadata: Metadata = {
  title: "Nabira",
  description: "AI inventory and procurement agents that keep a business stocked — with a human in control of every purchase.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// Applied before first paint so there's no flash of the wrong theme. Light is the default.
const THEME_SCRIPT = `try{var t=localStorage.getItem("nabira.theme");document.documentElement.dataset.theme=t==="dark"||t==="system"?t:"light"}catch(e){document.documentElement.dataset.theme="light"}`;
// Sidebar: the visitor's own choice if they made one, else pinned on large screens (≥1536px).
const SIDEBAR_SCRIPT = `try{var s=localStorage.getItem("nabira.sidebar");document.documentElement.dataset.sidebar=s==="pinned"||s==="collapsed"?s:(matchMedia("(min-width: 1536px)").matches?"pinned":"collapsed")}catch(e){document.documentElement.dataset.sidebar="collapsed"}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="light" data-sidebar="collapsed" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT + SIDEBAR_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
