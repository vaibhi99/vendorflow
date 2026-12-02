import type { CaseItem, EventItem, Validation } from "./api";

export const DOC_TYPES = [
  { value: "incorporation_certificate", label: "Incorporation certificate", short: "Incorporation", required: true },
  { value: "tax_certificate", label: "GST registration certificate", short: "GST certificate", required: true },
  { value: "bank_proof", label: "Bank account proof", short: "Bank proof", required: true },
  { value: "address_proof", label: "Address proof", short: "Address proof", required: false },
] as const;

export const docLabel = (value: string) => DOC_TYPES.find((d) => d.value === value)?.label ?? humanize(value);

export const caseRef = (id: number) => `VF-${String(id).padStart(4, "0")}`;

export function humanize(value: string): string {
  const text = value.replaceAll("_", " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export type Tone = "good" | "warning" | "serious" | "critical" | "info" | "neutral";

export const RECOMMENDATION_META: Record<string, { label: string; tone: Tone; hint: string }> = {
  REQUEST_INFORMATION: { label: "Request information", tone: "serious", hint: "Blocking issues: the vendor must correct or resend something." },
  MANUAL_REVIEW: { label: "Manual review", tone: "warning", hint: "No blockers, but a person must confirm flagged items before approval." },
  APPROVE_RECOMMENDED: { label: "Approve recommended", tone: "good", hint: "All configured checks passed. Approval still requires a reviewer." },
  PROCESSING_FAILED: { label: "Processing failed", tone: "critical", hint: "The assessment errored; nothing was approved. Retry the run." },
};

export const STATUS_META: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: "Pending", tone: "neutral" },
  APPROVED: { label: "Approved", tone: "good" },
  REJECTED: { label: "Rejected", tone: "critical" },
};

export const OUTCOME_META: Record<string, { label: string; tone: Tone }> = {
  PASS: { label: "Passed", tone: "good" },
  FAIL: { label: "Failed", tone: "critical" },
  REVIEW: { label: "Needs review", tone: "warning" },
  NOT_CONFIGURED: { label: "Not connected", tone: "neutral" },
};

export const isRunning = (c: Pick<CaseItem, "processing_state">) =>
  c.processing_state === "QUEUED" || c.processing_state === "RUNNING";

/** Where a case sits in the operating queue. One bucket per case. */
export type Queue = "not_assessed" | "running" | "blocked" | "review" | "ready" | "failed" | "approved" | "rejected";
export const QUEUE_META: Record<Queue, { label: string; tone: Tone; description: string }> = {
  not_assessed: { label: "Not assessed", tone: "neutral", description: "Submitted, assessment not run yet" },
  running: { label: "Running", tone: "info", description: "Assessment in progress" },
  blocked: { label: "Waiting on vendor", tone: "serious", description: "Blocking issues sent back to the vendor" },
  review: { label: "Needs review", tone: "warning", description: "Flagged items for a reviewer" },
  ready: { label: "Ready to approve", tone: "info", description: "All checks passed; awaiting sign-off" },
  failed: { label: "Processing failed", tone: "critical", description: "Run errored; retry required" },
  approved: { label: "Approved", tone: "good", description: "Reviewer approved" },
  rejected: { label: "Rejected", tone: "critical", description: "Reviewer rejected" },
};

export function queueOf(c: CaseItem): Queue {
  if (c.status === "APPROVED") return "approved";
  if (c.status === "REJECTED") return "rejected";
  if (isRunning(c)) return "running";
  switch (c.recommendation) {
    case "REQUEST_INFORMATION": return "blocked";
    case "MANUAL_REVIEW": return "review";
    case "APPROVE_RECOMMENDED": return "ready";
    case "PROCESSING_FAILED": return "failed";
    default: return "not_assessed";
  }
}

/** Findings a reviewer has to act on (failures and review flags). External verification is listed separately. */
export const openFindings = (validations: Validation[]) =>
  validations.filter((v) => v.outcome === "FAIL" || v.outcome === "REVIEW");

export function requiredDocsPresent(c: CaseItem) {
  const present = new Set(c.documents.map((d) => d.doc_type));
  const required = DOC_TYPES.filter((d) => d.required);
  return { have: required.filter((d) => present.has(d.value)).length, total: required.length };
}

/** Events belonging to the most recent assessment run (from its QUEUED event onwards). */
export function latestRunEvents(events: EventItem[]): EventItem[] {
  let start = -1;
  events.forEach((e, i) => {
    if (e.stage === "workflow" && e.status === "QUEUED") start = i;
  });
  return start === -1 ? [] : events.slice(start);
}

/** Seconds from QUEUED to COMPLETED/FAILED of the latest run, or null if no finished run. */
export function lastRunSeconds(events: EventItem[]): number | null {
  const run = latestRunEvents(events);
  const end = run.find((e) => e.stage === "workflow" && (e.status === "COMPLETED" || e.status === "FAILED"));
  if (!run.length || !end) return null;
  return (parseDate(end.created_at).getTime() - parseDate(run[0].created_at).getTime()) / 1000;
}

/** The API stores UTC; SQLite drops the offset, so treat offset-less timestamps as UTC. */
export function parseDate(value: string): Date {
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value}Z`);
}

export function relativeTime(value: string, now = Date.now()): string {
  const seconds = Math.round((now - parseDate(value).getTime()) / 1000);
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return formatDate(value);
}

export const formatDate = (value: string) =>
  parseDate(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

export const formatDateTime = (value: string) =>
  parseDate(value).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });

export const lastActivity = (c: CaseItem) => c.events.at(-1)?.created_at ?? c.updated_at;

export function formatDuration(seconds: number): string {
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  return `${Math.floor(seconds / 60)} m ${Math.round(seconds % 60)} s`;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
