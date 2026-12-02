"use client";

import Link from "next/link";
import { useMemo } from "react";
import { BarList, CHART, ChartFrame, ColumnChart, SegmentedBar, type Part } from "@/components/charts";
import { IconArrowRight, IconFlask, IconInbox, IconPlus } from "@/components/icons";
import { Card, EmptyState, ErrorBanner, LoadingBlock, PageHeader, QueueBadge, RecommendationBadge, StatTile } from "@/components/ui";
import { api, type ActivityItem, type CaseItem, type Rule } from "@/lib/api";
import {
  caseRef, formatDuration, lastActivity, lastRunSeconds, median, openFindings, parseDate, QUEUE_META, queueOf,
  relativeTime, requiredDocsPresent, type Queue,
} from "@/lib/domain";
import { useNow, useResource } from "@/lib/hooks";

const PIPELINE: { queue: Queue; color: string; ink: "light" | "dark" }[] = [
  { queue: "not_assessed", color: CHART.neutral, ink: "dark" },
  { queue: "running", color: CHART.pending, ink: "dark" },
  { queue: "blocked", color: CHART.serious, ink: "dark" },
  { queue: "review", color: CHART.warning, ink: "dark" },
  { queue: "ready", color: CHART.series1, ink: "light" },
  { queue: "failed", color: "#8f2a2a", ink: "light" },
  { queue: "approved", color: CHART.good, ink: "light" },
  { queue: "rejected", color: CHART.critical, ink: "light" },
];

function useDashboard(cases: CaseItem[], rules: Rule[]) {
  return useMemo(() => {
    const byQueue = new Map<Queue, number>();
    cases.forEach((c) => byQueue.set(queueOf(c), (byQueue.get(queueOf(c)) ?? 0) + 1));
    const assessed = cases.filter((c) => c.recommendation && c.recommendation !== "PROCESSING_FAILED");
    const withExceptions = assessed.filter((c) => openFindings(c.validations).length > 0);
    const runTimes = cases.map((c) => lastRunSeconds(c.events)).filter((v): v is number => v !== null);
    const decided = cases.filter((c) => c.status !== "PENDING");

    // Exception frequency: number of cases each rule flagged (failures + review flags).
    const ruleCounts = new Map<string, number>();
    assessed.forEach((c) => {
      new Set(openFindings(c.validations).map((v) => v.rule_id)).forEach((id) => ruleCounts.set(id, (ruleCounts.get(id) ?? 0) + 1));
    });
    const ruleTitle = new Map(rules.map((r) => [r.rule_id, r.title]));
    const exceptions = [...ruleCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 7)
      .map(([id, value]) => ({ key: id, label: id, sublabel: ruleTitle.get(id) ?? id, value, hint: undefined as string | undefined }));

    // Submissions per day, last 14 days (local time).
    const days: { key: string; label: string; full: string; value: number }[] = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      days.push({
        key: d.toISOString(),
        label: d.toLocaleDateString(undefined, { day: "numeric" }),
        full: d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }),
        value: 0,
      });
    }
    cases.forEach((c) => {
      const created = parseDate(c.created_at);
      created.setHours(0, 0, 0, 0);
      const diff = Math.round((today.getTime() - created.getTime()) / 86400000);
      if (diff >= 0 && diff < 14) days[13 - diff].value += 1;
    });

    const attention = cases
      .filter((c) => ["review", "blocked", "ready", "failed", "not_assessed"].includes(queueOf(c)))
      .sort((a, b) => {
        const order: Queue[] = ["failed", "review", "ready", "blocked", "not_assessed"];
        return order.indexOf(queueOf(a)) - order.indexOf(queueOf(b)) || lastActivity(b).localeCompare(lastActivity(a));
      })
      .slice(0, 6);

    return { byQueue, assessed, withExceptions, runTimes, decided, exceptions, days, attention };
  }, [cases, rules]);
}

export default function DashboardPage() {
  const now = useNow();
  const cases = useResource("cases", api.cases, () => 5000);
  const rules = useResource("rules", api.rules);
  const activity = useResource("events-8", () => api.events(8), () => 5000);
  const list = useMemo(() => cases.data ?? [], [cases.data]);
  const d = useDashboard(list, rules.data ?? []);

  const exceptionRate = d.assessed.length ? Math.round((d.withExceptions.length / d.assessed.length) * 100) : null;
  const medianRun = median(d.runTimes);
  const awaiting = (d.byQueue.get("review") ?? 0) + (d.byQueue.get("ready") ?? 0);
  const blocked = d.byQueue.get("blocked") ?? 0;
  const parts: Part[] = PIPELINE.map((p) => ({
    key: p.queue, label: QUEUE_META[p.queue].label, value: d.byQueue.get(p.queue) ?? 0, color: p.color, ink: p.ink,
    href: `/cases?queue=${p.queue}`,
  }));

  return (
    <div className="page">
      <PageHeader
        eyebrow="Procurement · India"
        title="Onboarding overview"
        description="Every vendor submission, where it is in the pipeline, and what needs a human."
        actions={<>
          <Link href="/cases/new?tab=demo" className="btn btn-secondary"><IconFlask size={15} />Run a demo scenario</Link>
          <Link href="/cases/new" className="btn btn-primary"><IconPlus size={15} />New submission</Link>
        </>}
      />
      {cases.error && <ErrorBanner message={cases.error} onRetry={cases.reload} />}

      <div className="statGrid">
        <StatTile label="Vendor cases" value={cases.data ? list.length : "–"} detail={`${d.decided.length} decided · ${list.length - d.decided.length} open`} />
        <StatTile label="Awaiting reviewer" tone="warning" value={cases.data ? awaiting : "–"} detail="Assessed, needs a sign-off" />
        <StatTile label="Waiting on vendor" tone="serious" value={cases.data ? blocked : "–"} detail="Blocking issues to resolve" />
        <StatTile label="Exception rate" value={exceptionRate === null ? "–" : `${exceptionRate}%`} detail={`${d.withExceptions.length} of ${d.assessed.length} assessed cases flagged`} />
        <StatTile label="Median run time" value={medianRun === null ? "–" : formatDuration(medianRun)} detail="Queued → recommendation" />
      </div>

      <div className="grid-2-1">
        <Card title="Pipeline" subtitle="Where every case sits right now. Select a stage to open its queue.">
          {!cases.data ? <LoadingBlock rows={2} /> : (
            <ChartFrame chart={<SegmentedBar parts={parts} />} table={{ head: ["Stage", "Cases"], rows: parts.map((p) => [p.label, p.value]) }} />
          )}
        </Card>
        <Card title="Submissions" subtitle="New vendor cases per day, last 14 days">
          {!cases.data ? <LoadingBlock rows={3} /> : (
            <ChartFrame chart={<ColumnChart points={d.days} />} table={{ head: ["Day", "Submissions"], rows: d.days.map((p) => [p.full, p.value]) }} />
          )}
        </Card>
      </div>

      <div className="grid-2-1">
        <Card
          title="Needs attention"
          subtitle="Open cases ordered by urgency"
          actions={<Link href="/cases" className="btn btn-ghost btn-sm">All cases <IconArrowRight size={14} /></Link>}
          flush
        >
          {!cases.data ? <div className="pad"><LoadingBlock /></div> : d.attention.length === 0 ? (
            <EmptyState icon={<IconInbox size={22} />} title="Nothing waiting" action={<Link className="btn btn-primary btn-sm" href="/cases/new">Create a submission</Link>}>
              New or flagged submissions will appear here.
            </EmptyState>
          ) : (
            <table className="dataTable">
              <thead><tr><th>Vendor</th><th>Stage</th><th>Recommendation</th><th className="num">Open items</th><th className="num">Docs</th><th>Updated</th></tr></thead>
              <tbody>
                {d.attention.map((c) => {
                  const docs = requiredDocsPresent(c);
                  return (
                    <tr key={c.id} className="rowLink">
                      <td><Link href={`/cases/${c.id}`} className="cellLink"><strong>{c.vendor_name}</strong><span className="sub">{caseRef(c.id)}</span></Link></td>
                      <td><QueueBadge queue={queueOf(c)} /></td>
                      <td><RecommendationBadge value={c.recommendation} /></td>
                      <td className="num">{c.recommendation ? openFindings(c.validations).length : "–"}</td>
                      <td className="num">{docs.have}/{docs.total}</td>
                      <td className="muted nowrap">{relativeTime(lastActivity(c), now)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Top exceptions" subtitle="Cases flagged by each rule" actions={<Link href="/rules" className="btn btn-ghost btn-sm">Rules <IconArrowRight size={14} /></Link>}>
          {!cases.data ? <LoadingBlock /> : d.exceptions.length === 0 ? (
            <EmptyState title="No exceptions yet">Run an assessment to see which checks fire most often.</EmptyState>
          ) : (
            <ChartFrame
              chart={<BarList rows={d.exceptions.map((e) => ({ ...e, href: `/rules#${e.key}` }))} />}
              table={{ head: ["Rule", "Cases"], rows: d.exceptions.map((e) => [`${e.key} · ${e.sublabel}`, e.value]) }}
            />
          )}
        </Card>
      </div>

      <Card title="Recent activity" subtitle="Latest workflow events across all cases" actions={<Link href="/activity" className="btn btn-ghost btn-sm">Audit trail <IconArrowRight size={14} /></Link>}>
        <ActivityFeed items={activity.data} now={now} />
      </Card>
    </div>
  );
}

function ActivityFeed({ items, now }: { items: ActivityItem[] | undefined; now: number }) {
  if (!items) return <LoadingBlock />;
  if (!items.length) return <EmptyState title="No activity yet">Events appear here as cases move through the workflow.</EmptyState>;
  return (
    <ul className="feed">
      {items.map((e) => (
        <li key={e.id}>
          <span className={`logDot tone-dot-${e.status === "COMPLETED" ? "good" : e.status === "FAILED" ? "critical" : e.status === "NEEDS_REVIEW" ? "warning" : "info"}`} aria-hidden />
          <div className="feedBody">
            <p><Link href={`/cases/${e.vendor_case_id}`}><strong>{e.vendor_name}</strong></Link> <span className="muted">· {e.stage.replaceAll("_", " ")}</span></p>
            <p className="feedMsg">{e.message}</p>
          </div>
          <span className="muted nowrap small">{relativeTime(e.created_at, now)}</span>
        </li>
      ))}
    </ul>
  );
}
