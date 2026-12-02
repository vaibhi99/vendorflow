"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { createContext, useCallback, useContext, useState } from "react";
import { OUTCOME_META, QUEUE_META, RECOMMENDATION_META, STATUS_META, type Queue, type Tone } from "@/lib/domain";
import { IconAlert, IconCheck, IconClock, IconInfo, IconLoader, IconMinus, IconX } from "./icons";

const TONE_ICON: Record<Tone, ReactNode> = {
  good: <IconCheck size={12} strokeWidth={2.6} />,
  warning: <IconAlert size={12} strokeWidth={2.4} />,
  serious: <IconAlert size={12} strokeWidth={2.4} />,
  critical: <IconX size={12} strokeWidth={2.6} />,
  info: <IconInfo size={12} strokeWidth={2.4} />,
  neutral: <IconMinus size={12} strokeWidth={2.6} />,
};

/** Status always pairs color with an icon and a label, never color alone. */
export function Badge({ tone, children, icon = true, title }: { tone: Tone; children: ReactNode; icon?: boolean; title?: string }) {
  return (
    <span className={`badge tone-${tone}`} title={title}>
      {icon && TONE_ICON[tone]}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const meta = STATUS_META[status] ?? { label: status, tone: "neutral" as Tone };
  if (status === "PENDING") return <span className="badge tone-neutral"><IconClock size={12} strokeWidth={2.4} />Pending</span>;
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function RecommendationBadge({ value }: { value: string | null }) {
  if (!value) return <span className="badge tone-neutral">Not assessed</span>;
  const meta = RECOMMENDATION_META[value] ?? { label: value, tone: "neutral" as Tone, hint: "" };
  return <Badge tone={meta.tone} title={meta.hint}>{meta.label}</Badge>;
}

export function OutcomeBadge({ outcome }: { outcome: string }) {
  const meta = OUTCOME_META[outcome] ?? { label: outcome, tone: "neutral" as Tone };
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function QueueBadge({ queue }: { queue: Queue }) {
  const meta = QUEUE_META[queue];
  if (queue === "running") {
    return <span className="badge tone-info"><IconLoader size={12} strokeWidth={2.4} />Running</span>;
  }
  return <Badge tone={meta.tone}>{meta.label}</Badge>;
}

export function SeverityTag({ severity }: { severity: string }) {
  const label = severity === "BLOCKING" ? "Blocking" : severity === "REVIEW" ? "Review" : "Info";
  return <span className={`sevTag sev-${severity.toLowerCase()}`}>{label}</span>;
}

export function Card({ title, subtitle, actions, children, className = "", flush = false }: {
  title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="cardHeader">
          <div>
            {title && <h2 className="cardTitle">{title}</h2>}
            {subtitle && <p className="cardSubtitle">{subtitle}</p>}
          </div>
          {actions && <div className="cardActions">{actions}</div>}
        </header>
      )}
      <div className={flush ? "cardBody flush" : "cardBody"}>{children}</div>
    </section>
  );
}

export function PageHeader({ eyebrow, title, description, actions, back }: {
  eyebrow?: ReactNode; title: ReactNode; description?: ReactNode; actions?: ReactNode; back?: { href: string; label: string };
}) {
  return (
    <div className="pageHeader">
      <div className="pageHeaderText">
        {back && <Link className="backLink" href={back.href}>← {back.label}</Link>}
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {description && <p className="pageDescription">{description}</p>}
      </div>
      {actions && <div className="pageActions">{actions}</div>}
    </div>
  );
}

export function StatTile({ label, value, detail, tone }: { label: string; value: ReactNode; detail?: ReactNode; tone?: Tone }) {
  return (
    <div className="statTile">
      <span className="statLabel">{tone && <span className={`statDot dot-${tone}`} aria-hidden />}{label}</span>
      <strong className="statValue">{value}</strong>
      {detail && <span className="statDetail">{detail}</span>}
    </div>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="emptyState">
      {icon && <div className="emptyIcon">{icon}</div>}
      <p className="emptyTitle">{title}</p>
      {children && <p className="emptyText">{children}</p>}
      {action && <div className="emptyAction">{action}</div>}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="banner banner-critical" role="alert">
      <IconAlert size={16} />
      <span>{message}</span>
      {onRetry && <button className="btn btn-sm btn-secondary" onClick={onRetry}>Retry</button>}
    </div>
  );
}

export function Skeleton({ height = 16, width = "100%" }: { height?: number; width?: number | string }) {
  return <span className="skeleton" style={{ height, width }} />;
}

export function LoadingBlock({ rows = 4 }: { rows?: number }) {
  return (
    <div className="loadingBlock" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} height={14} width={`${90 - i * 12}%`} />)}
    </div>
  );
}

// ---------------------------------------------------------------------------------- Toasts
type Toast = { id: number; tone: Tone; text: string };
const ToastContext = createContext<(tone: Tone, text: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((tone: Tone, text: string) => {
    const id = Date.now() + Math.random();
    setToasts((current) => [...current.slice(-3), { id, tone, text }]);
    setTimeout(() => setToasts((current) => current.filter((t) => t.id !== id)), tone === "critical" ? 7000 : 4200);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toastStack" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            {TONE_ICON[t.tone]}
            <span>{t.text}</span>
            <button className="toastClose" aria-label="Dismiss" onClick={() => setToasts((c) => c.filter((x) => x.id !== t.id))}>
              <IconX size={12} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
