"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { IconPulse } from "@/components/icons";
import { Card, EmptyState, ErrorBanner, LoadingBlock, PageHeader } from "@/components/ui";
import { api } from "@/lib/api";
import { caseRef, formatDateTime, humanize } from "@/lib/domain";
import { useResource } from "@/lib/hooks";

const STAGES = [
  { key: "all", label: "All events" },
  { key: "human_review", label: "Reviewer decisions" },
  { key: "decision", label: "Recommendations" },
  { key: "document_extraction", label: "Document reading" },
  { key: "document_upload", label: "Uploads" },
  { key: "communication", label: "Follow-ups" },
];
const STATUS_TONE: Record<string, string> = { COMPLETED: "good", RUNNING: "info", QUEUED: "info", NEEDS_REVIEW: "warning", FAILED: "critical" };

export function ActivityView() {
  const events = useResource("events-500", () => api.events(500), () => 5000);
  const [stage, setStage] = useState("all");
  const rows = useMemo(() => (events.data ?? []).filter((e) => stage === "all" || e.stage === stage), [events.data, stage]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="Compliance"
        title="Audit trail"
        description="Every action the system or a reviewer took, in order. Events are append-only and tied to their case."
      />
      <div className="toolbar">
        <div className="chips">
          {STAGES.map((s) => (
            <button key={s.key} className={`chip ${stage === s.key ? "on" : ""}`} onClick={() => setStage(s.key)}>{s.label}</button>
          ))}
        </div>
      </div>
      {events.error && <ErrorBanner message={events.error} onRetry={events.reload} />}
      <Card flush>
        {!events.data ? <div className="pad"><LoadingBlock rows={8} /></div> : rows.length === 0 ? (
          <EmptyState icon={<IconPulse size={22} />} title="No events">Nothing has been recorded for this filter yet.</EmptyState>
        ) : (
          <div className="tableScroll">
            <table className="dataTable">
              <thead><tr><th>Time</th><th>Case</th><th>Stage</th><th>Status</th><th>Event</th></tr></thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap muted mono small">{formatDateTime(e.created_at)}</td>
                    <td className="nowrap">
                      <Link href={`/cases/${e.vendor_case_id}`} className="cellLink">
                        <strong>{e.vendor_name}</strong>
                        <span className="sub mono">{caseRef(e.vendor_case_id)}</span>
                      </Link>
                    </td>
                    <td className="nowrap">{humanize(e.stage)}</td>
                    <td className="nowrap"><span className="statusInline"><span className={`logDot tone-dot-${STATUS_TONE[e.status] ?? "neutral"}`} aria-hidden />{humanize(e.status)}</span></td>
                    <td className="eventMsg">
                      {e.message}
                      {e.stage === "human_review" && typeof e.details?.reason === "string" && <span className="quote block small">“{e.details.reason}”</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {events.data && <p className="tableFoot">Showing the latest {rows.length} event{rows.length === 1 ? "" : "s"}{stage !== "all" ? " for this filter" : ""}.</p>}
    </div>
  );
}
