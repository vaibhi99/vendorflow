"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { useResource } from "@/lib/hooks";
import { IconDashboard, IconInbox, IconPlus, IconPulse, IconShield } from "./icons";
import { ToastProvider } from "./ui";

const NAV = [
  { href: "/", label: "Dashboard", icon: IconDashboard, match: (p: string) => p === "/" },
  { href: "/cases", label: "Vendor cases", icon: IconInbox, match: (p: string) => p === "/cases" || /^\/cases\/\d+/.test(p) },
  { href: "/cases/new", label: "New submission", icon: IconPlus, match: (p: string) => p === "/cases/new" },
  { href: "/rules", label: "Rules & policy", icon: IconShield, match: (p: string) => p.startsWith("/rules") },
  { href: "/activity", label: "Audit trail", icon: IconPulse, match: (p: string) => p.startsWith("/activity") },
];

function ConnectionStatus() {
  const health = useResource("health", api.health, () => 15000);
  if (health.loading && !health.data) return <div className="connection"><span className="connDot" />Connecting…</div>;
  if (health.error || !health.data) {
    return (
      <div className="connection conn-down" title={health.error ?? undefined}>
        <span className="connDot" />API unreachable
      </div>
    );
  }
  const p = health.data.providers;
  return (
    <div className="connection conn-up">
      <div className="connRow"><span className="connDot" />API connected</div>
      <dl className="providerList">
        <div><dt>Extraction</dt><dd>{p.extraction === "openai" ? "OpenAI" : "Local parser"}</dd></div>
        <div><dt>OCR</dt><dd className={p.ocr ? "" : "muted"}>{p.ocr ? "Azure DI" : "Not connected"}</dd></div>
        <div><dt>Registry / bank</dt><dd className="muted">Not connected</dd></div>
      </dl>
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? "/";
  return (
    <ToastProvider>
      <div className="appShell">
        <aside className="sidebar">
          <Link href="/" className="brand">
            <span className="brandMark" aria-hidden>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m4 6 8 13 8-13" /></svg>
            </span>
            <span className="brandText">
              <strong>VendorFlow</strong>
              <small>Vendor onboarding</small>
            </span>
          </Link>
          <nav className="nav" aria-label="Main">
            {NAV.map((item) => {
              const active = item.match(pathname);
              const Icon = item.icon;
              return (
                <Link key={item.href} href={item.href} className={`navItem ${active ? "active" : ""}`} aria-current={active ? "page" : undefined}>
                  <Icon size={17} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
          <div className="sidebarFooter">
            <ConnectionStatus />
            <p className="sidebarNote">Prototype · synthetic data only</p>
          </div>
        </aside>
        <main className="content">{children}</main>
      </div>
    </ToastProvider>
  );
}
