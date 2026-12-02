"use client";

import type { ReactNode } from "react";
import { useEffect, useRef } from "react";
import type { CaseItem, EventItem } from "@/lib/api";
import { formatDuration, isRunning, lastRunSeconds, latestRunEvents, parseDate, RECOMMENDATION_META } from "@/lib/domain";
import { IconAlert, IconCheck, IconLoader, IconX } from "./icons";

type StageState = "done" | "active" | "pending" | "warn" | "failed";
type Stage = { key: string; title: string; caption: string; state: StageState; detail: string };

function stageList(c: CaseItem): Stage[] {
  const run = latestRunEvents(c.events);
  const running = isRunning(c);
  const has = (stage: string, status?: string) => run.some((e) => e.stage === stage && (!status || e.status === status));
  const docEvents = run.filter((e) => e.stage === "document_extraction");
  const docsDone = docEvents.filter((e) => e.status !== "RUNNING").length;
  const docProblems = docEvents.filter((e) => e.status === "NEEDS_REVIEW" || e.status === "FAILED").length;
  const validation = run.find((e) => e.stage === "validation");
  const vd = (validation?.details ?? {}) as { passed?: number; review?: number; failed?: number };
  const failedRun = c.processing_state === "FAILED";
  const finished = c.status !== "PENDING";
  const rec = c.recommendation ? RECOMMENDATION_META[c.recommendation] : null;
  const nDocs = c.documents.length;

  const stages: Stage[] = [
    {
      key: "intake", title: "Intake", caption: "Submission & files",
      state: run.length ? (has("intake") ? "done" : "active") : "done",
      detail: `${nDocs} document${nDocs === 1 ? "" : "s"} attached`,
    },
    {
      key: "extract", title: "Read documents", caption: "Text, OCR & AI extraction",
      state: has("normalization") ? (docProblems ? "warn" : "done") : docEvents.length ? "active" : "pending",
      detail: has("normalization") && nDocs === 0 ? "No documents attached"
        : docEvents.length ? `${docsDone}/${nDocs} read${docProblems ? ` · ${docProblems} unreadable` : ""}` : "Waiting",
    },
    {
      key: "normalize", title: "Normalise", caption: "Names, suffixes, IDs",
      state: has("normalization") ? "done" : "pending",
      detail: has("normalization") ? "Ready to compare" : "Waiting",
    },
    {
      key: "validate", title: "Validate", caption: "Deterministic rules",
      state: validation ? (vd.failed ? "failed" : vd.review ? "warn" : "done") : has("normalization") ? "active" : "pending",
      detail: validation ? `${vd.passed ?? 0} passed · ${vd.review ?? 0} review · ${vd.failed ?? 0} failed` : "Waiting",
    },
    {
      key: "recommend", title: "Recommend", caption: "Decision with reasons",
      state: has("decision") ? (c.recommendation === "REQUEST_INFORMATION" ? "failed" : c.recommendation === "MANUAL_REVIEW" ? "warn" : "done") : validation ? "active" : "pending",
      detail: has("decision") && rec ? rec.label : "Waiting",
    },
    {
      key: "human", title: "Human decision", caption: "Reviewer signs off",
      state: finished ? (c.status === "APPROVED" ? "done" : "failed") : c.recommendation && !running ? "active" : "pending",
      detail: finished ? `${c.status === "APPROVED" ? "Approved" : "Rejected"} by ${c.reviews.at(-1)?.reviewer ?? "reviewer"}` : c.recommendation && !running ? "Awaiting reviewer" : "Waiting",
    },
  ];

  if (!run.length) {
    // Never assessed: only intake is complete.
    return stages.map((s, i) => (i === 0 ? s : { ...s, state: "pending", detail: i === 1 ? "Run the assessment to start" : "Waiting" }));
  }
  if (failedRun) {
    const firstOpen = stages.findIndex((s) => s.state === "active" || s.state === "pending");
    return stages.map((s, i) => (i === firstOpen ? { ...s, state: "failed", detail: "Processing error" } : s));
  }
  if (running) {
    // Exactly one active stage while running: the first stage not finished yet.
    let seenActive = false;
    return stages.map((s) => {
      if (s.state === "active" || (s.state === "pending" && !seenActive)) {
        if (seenActive) return { ...s, state: "pending" as const };
        seenActive = true;
        return { ...s, state: "active" as const };
      }
      return s;
    });
  }
  return stages;
}

const STATE_ICON: Record<StageState, ReactNode> = {
  done: <IconCheck size={14} strokeWidth={2.8} />,
  active: <IconLoader size={14} strokeWidth={2.6} />,
  pending: null,
  warn: <IconAlert size={13} strokeWidth={2.6} />,
  failed: <IconX size={14} strokeWidth={2.8} />,
};

const STATUS_TONE: Record<string, string> = {
  COMPLETED: "good", RUNNING: "info", QUEUED: "info", NEEDS_REVIEW: "warning", FAILED: "critical", DRAFT: "neutral", REMOVED: "neutral",
};

function offset(event: EventItem, start: EventItem | undefined) {
  if (!start) return "";
  const seconds = (parseDate(event.created_at).getTime() - parseDate(start.created_at).getTime()) / 1000;
  return `+${seconds.toFixed(1)}s`;
}

export function RunView({ data }: { data: CaseItem }) {
  const logRef = useRef<HTMLOListElement>(null);
  const lastEventId = data.events.at(-1)?.id;
  useEffect(() => {
    // Keep the newest event in view as the run streams in (DOM sync only, no state).
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastEventId]);
  const stages = stageList(data);
  const run = latestRunEvents(data.events);
  const running = isRunning(data);
  const duration = lastRunSeconds(data.events);
  const log = run.filter((e) => e.stage !== "workflow" || e.status !== "QUEUED");
  const activeIndex = stages.findIndex((s) => s.state === "active");
  const progress = Math.max(0, stages.filter((s) => s.state !== "pending" && s.state !== "active").length) / stages.length;

  return (
    <div className="runView">
      <div className="runMeta">
        <span className={`runPill ${running ? "live" : ""}`}>
          {running ? <><span className="pulseDot" />Live: {data.processing_state === "QUEUED" ? "queued" : `running${activeIndex >= 0 ? ` · ${stages[activeIndex].title.toLowerCase()}` : ""}`}</>
            : run.length ? (data.processing_state === "FAILED" ? "Last run failed" : "Last run complete") : "Not run yet"}
        </span>
        {!running && duration !== null && <span className="runDuration">Took {formatDuration(duration)}</span>}
        {run[0] && <span className="runDuration">Started {parseDate(run[0].created_at).toLocaleTimeString()}</span>}
      </div>
      <ol className="stepper" aria-label="Workflow stages">
        {stages.map((s, i) => (
          <li key={s.key} className={`step step-${s.state}`} aria-current={s.state === "active" ? "step" : undefined}>
            <div className="stepTrack">
              <span className="stepNode">{STATE_ICON[s.state] ?? <span className="stepNum">{i + 1}</span>}</span>
              {i < stages.length - 1 && <span className="stepLine" />}
            </div>
            <div className="stepText">
              <strong>{s.title}</strong>
              <span className="stepCaption">{s.caption}</span>
              <span className="stepDetail">{s.detail}</span>
            </div>
          </li>
        ))}
      </ol>
      <div className="progressTrack" aria-hidden><span style={{ width: `${progress * 100}%` }} className={running ? "animated" : ""} /></div>
      {log.length > 0 && (
        <ol className="runLog" aria-live="polite" ref={logRef}>
          {log.map((e) => (
            <li key={e.id} className="runLogItem">
              <span className="runLogTime">{offset(e, run[0])}</span>
              <span className={`logDot tone-dot-${STATUS_TONE[e.status] ?? "neutral"}`} aria-hidden />
              <span className="runLogStage">{e.stage.replaceAll("_", " ")}</span>
              <span className="runLogMsg">{e.message}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
