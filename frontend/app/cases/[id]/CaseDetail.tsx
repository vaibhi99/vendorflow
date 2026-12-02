"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { IconFile, IconInbox, IconLoader, IconPlay, IconRefresh } from "@/components/icons";
import { RunView } from "@/components/RunView";
import { Card, EmptyState, ErrorBanner, LoadingBlock, QueueBadge, RecommendationBadge, StatusBadge, useToast } from "@/components/ui";
import { api, ApiError, type CaseItem, type Rule } from "@/lib/api";
import { caseRef, formatDateTime, isRunning, queueOf, requiredDocsPresent } from "@/lib/domain";
import { useResource } from "@/lib/hooks";
import { AuditTab, ChecksTab, CommunicationTab, OverviewTab } from "./tabs";
import { DecisionPanel } from "./DecisionPanel";
import { DocumentsTab } from "./DocumentsTab";

export type TabKey = "overview" | "checks" | "documents" | "communication" | "audit";

export function CaseDetail({ id, initialTab }: { id: number; initialTab: TabKey }) {
  const toast = useToast();
  const resource = useResource(`case-${id}`, () => api.case(id), (data) => (data && isRunning(data) ? 600 : null));
  const rules = useResource("rules", api.rules);
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [starting, setStarting] = useState(false);
  const ruleIndex = useMemo(() => new Map((rules.data ?? []).map((r) => [r.rule_id, r] as [string, Rule])), [rules.data]);

  const data = resource.data;
  if (!data) {
    if (resource.error) {
      const missing = resource.error === "Vendor case not found";
      return (
        <div className="page">
          {missing ? (
            <Card>
              <EmptyState icon={<IconInbox size={22} />} title={`Case ${caseRef(id)} does not exist`} action={<Link href="/cases" className="btn btn-primary btn-sm">Back to cases</Link>}>
                It may have been removed by a demo reset.
              </EmptyState>
            </Card>
          ) : <ErrorBanner message={resource.error} onRetry={resource.reload} />}
        </div>
      );
    }
    return <div className="page"><Card><LoadingBlock rows={6} /></Card></div>;
  }

  const running = isRunning(data);
  const finalized = data.status !== "PENDING";
  const docs = requiredDocsPresent(data);

  const update = (next: CaseItem) => resource.mutate(next);

  async function runAssessment() {
    setStarting(true);
    try {
      update(await api.process(id));
      resource.reload(); // restart polling now that the case is queued
    } catch (e) {
      toast("critical", e instanceof ApiError ? e.message : "Could not start the assessment");
    } finally {
      setStarting(false);
    }
  }

  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: "overview", label: "Overview" },
    { key: "checks", label: "Checks", count: data.validations.length || undefined },
    { key: "documents", label: "Documents", count: data.documents.length },
    { key: "communication", label: "Vendor follow-up", count: data.communications.length || undefined },
    { key: "audit", label: "Audit trail", count: data.events.length },
  ];

  return (
    <div className="page">
      <div className="caseHeader">
        <div>
          <Link className="backLink" href="/cases">← Vendor cases</Link>
          <p className="eyebrow mono">{caseRef(data.id)} · {data.country === "IN" ? "India" : data.country} · submitted {formatDateTime(data.created_at)}</p>
          <h1>{data.vendor_name}</h1>
          <div className="badgeRow">
            <QueueBadge queue={queueOf(data)} />
            <RecommendationBadge value={data.recommendation} />
            <StatusBadge status={data.status} />
          </div>
        </div>
        <div className="pageActions">
          <button className="btn btn-ghost" onClick={resource.reload} title="Refresh"><IconRefresh size={15} />Refresh</button>
          {!finalized && (
            <button className="btn btn-primary" onClick={() => void runAssessment()} disabled={running || starting}>
              {running || starting ? <><IconLoader size={15} />Assessing…</> : <><IconPlay size={13} />{data.recommendation ? "Re-run assessment" : "Run assessment"}</>}
            </button>
          )}
        </div>
      </div>
      {resource.error && <ErrorBanner message={`Showing last known state. ${resource.error}`} onRetry={resource.reload} />}
      {!finalized && !running && docs.have < docs.total && (
        <div className="banner banner-info">
          <IconFile size={16} />
          <span>{docs.total - docs.have} required document{docs.total - docs.have === 1 ? " is" : "s are"} missing. You can still run the assessment: it will ask the vendor for them.</span>
          <button className="btn btn-sm btn-secondary" onClick={() => setTab("documents")}>Attach documents</button>
        </div>
      )}

      <Card title="Live run" subtitle="Each stage is persisted as it executes. The decision is explainable step by step." className="runCard">
        <RunView data={data} />
      </Card>

      <div className="detailGrid">
        <div className="detailMain">
          <div className="tabs" role="tablist">
            {tabs.map((t) => (
              <button key={t.key} role="tab" aria-selected={tab === t.key} className={`tab ${tab === t.key ? "on" : ""}`} onClick={() => setTab(t.key)}>
                {t.label}{t.count !== undefined && <span className="tabCount">{t.count}</span>}
              </button>
            ))}
          </div>
          <div className="tabPanel" role="tabpanel">
            {tab === "overview" && <OverviewTab data={data} rules={ruleIndex} onOpenChecks={() => setTab("checks")} />}
            {tab === "checks" && <ChecksTab data={data} rules={ruleIndex} />}
            {tab === "documents" && <DocumentsTab data={data} onChange={update} />}
            {tab === "communication" && <CommunicationTab data={data} rules={ruleIndex} onChange={resource.reload} />}
            {tab === "audit" && <AuditTab data={data} />}
          </div>
        </div>
        <aside className="detailSide">
          <DecisionPanel data={data} onChange={update} onShowChecks={() => setTab("checks")} />
          <Card title="Declared by vendor">
            <dl className="kv">
              <div><dt>Legal name</dt><dd>{data.vendor_name}</dd></div>
              <div><dt>CIN</dt><dd className="mono">{data.registration_number ?? <span className="muted">Not supplied</span>}</dd></div>
              <div><dt>GSTIN</dt><dd className="mono">{data.gstin ?? <span className="muted">Not supplied</span>}</dd></div>
              <div><dt>Bank account holder</dt><dd>{data.bank_account_holder ?? <span className="muted">Not supplied</span>}</dd></div>
              <div><dt>Contact</dt><dd>{data.contact_email ?? <span className="muted">Not supplied</span>}</dd></div>
            </dl>
          </Card>
        </aside>
      </div>
    </div>
  );
}
