"use client";

import { useState } from "react";
import { IconAlert, IconCheck, IconCopy, IconInfo, IconLoader, IconMail, IconMinus, IconX } from "@/components/icons";
import { EmptyState, OutcomeBadge, SeverityTag, useToast } from "@/components/ui";
import { api, type CaseItem, type Rule, type Validation } from "@/lib/api";
import { formatDateTime, humanize, isRunning, OUTCOME_META } from "@/lib/domain";

type RuleIndex = Map<string, Rule>;

const OUTCOME_ORDER = ["FAIL", "REVIEW", "NOT_CONFIGURED", "PASS"];
const OUTCOME_ICON: Record<string, React.ReactNode> = {
  PASS: <IconCheck size={14} strokeWidth={2.6} />,
  FAIL: <IconX size={14} strokeWidth={2.6} />,
  REVIEW: <IconAlert size={13} strokeWidth={2.4} />,
  NOT_CONFIGURED: <IconMinus size={14} strokeWidth={2.6} />,
};

// ------------------------------------------------------------------------------- Overview
type CellState = "match" | "differs" | "absent" | "unread" | "na";
type Cell = { value: string | null; state: CellState };

function crossReference(data: CaseItem) {
  const docOf = (type: string) => data.documents.find((d) => d.doc_type === type);
  const field = (docId: number | undefined, name: string) =>
    docId === undefined ? null : data.extracted_fields.find((f) => f.document_id === docId && f.field_name === name)?.value ?? null;
  const validationFor = (rule: string, docId?: number) =>
    data.validations.find((v) => v.rule_id === rule && (docId === undefined || v.evidence?.document_id === docId));

  const cell = (type: string, fieldName: string, rule: string, scoped: boolean): Cell => {
    const doc = docOf(type);
    if (!doc) return { value: null, state: "absent" };
    if (doc.extraction_status !== "EXTRACTED") return { value: null, state: doc.extraction_status === "NOT_PROCESSED" ? "na" : "unread" };
    const value = field(doc.id, fieldName);
    if (!value) return { value: null, state: "na" };
    const v = validationFor(rule, scoped ? doc.id : undefined);
    return { value, state: !v ? "na" : v.outcome === "PASS" ? "match" : "differs" };
  };
  const blank: Cell = { value: null, state: "na" };

  return [
    { label: "Legal name", form: data.vendor_name, mono: false, cells: [cell("incorporation_certificate", "legal_name", "NAME-001", true), cell("tax_certificate", "legal_name", "NAME-001", true), blank] },
    { label: "Registration no. (CIN)", form: data.registration_number, mono: true, cells: [cell("incorporation_certificate", "registration_number", "REG-002", false), blank, blank] },
    { label: "GSTIN", form: data.gstin, mono: true, cells: [blank, cell("tax_certificate", "gstin", "IN-GST-002", false), blank] },
    { label: "Bank account holder", form: data.bank_account_holder, mono: false, cells: [blank, blank, cell("bank_proof", "account_holder", "BANK-001", true)] },
  ];
}

function MatrixCell({ cell, mono }: { cell: Cell; mono: boolean }) {
  if (cell.value === null) {
    const text = cell.state === "absent" ? "Not uploaded" : cell.state === "unread" ? "Unreadable" : "";
    return <td className={`xcell xcell-${cell.state}`}>{text ? <span className="muted small">{text}</span> : <span className="xdot" aria-hidden>·</span>}</td>;
  }
  return (
    <td className={`xcell xcell-${cell.state}`}>
      <span className={mono ? "mono" : ""}>{cell.value}</span>
      {cell.state === "match" && <span className="xmark good" title="Matches the form"><IconCheck size={12} strokeWidth={2.8} /> matches</span>}
      {cell.state === "differs" && <span className="xmark warn" title="Differs from the form"><IconAlert size={12} strokeWidth={2.6} /> differs</span>}
    </td>
  );
}

export function OverviewTab({ data, rules, onOpenChecks }: { data: CaseItem; rules: RuleIndex; onOpenChecks: () => void }) {
  const running = isRunning(data);
  const assessed = Boolean(data.recommendation) && !running;
  const findings = data.validations
    .filter((v) => v.outcome !== "PASS")
    .sort((a, b) => OUTCOME_ORDER.indexOf(a.outcome) - OUTCOME_ORDER.indexOf(b.outcome));
  const passed = data.validations.filter((v) => v.outcome === "PASS").length;
  const rows = crossReference(data);

  return (
    <div className="stack-lg">
      <section>
        <h3 className="sectionTitle">Why this recommendation</h3>
        {!assessed ? (
          <EmptyState title={running ? "Assessment running…" : "Not assessed yet"}>
            {running ? "Findings will appear here as soon as validation completes." : "Attach the documents and run the assessment to see findings."}
          </EmptyState>
        ) : (
          <>
            <ul className="findingList">
              {findings.map((v) => <FindingRow key={v.id} v={v} rule={rules.get(v.rule_id)} />)}
            </ul>
            <p className="muted small">
              {passed} other check{passed === 1 ? "" : "s"} passed.{" "}
              <button className="linkButton" onClick={onOpenChecks}>View all checks →</button>
            </p>
          </>
        )}
      </section>

      <section>
        <h3 className="sectionTitle">Form vs. documents</h3>
        <p className="muted small">What the vendor typed, side by side with what each document actually says.</p>
        <div className="tableScroll">
          <table className="xref">
            <thead>
              <tr><th></th><th>Vendor form</th><th>Incorporation cert.</th><th>GST certificate</th><th>Bank proof</th></tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row">{row.label}</th>
                  <td className={row.mono ? "mono formCell" : "formCell"}>{row.form ?? <span className="muted small">Not supplied</span>}</td>
                  {row.cells.map((c, i) => <MatrixCell key={i} cell={c} mono={row.mono} />)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function FindingRow({ v, rule }: { v: Validation; rule?: Rule }) {
  return (
    <li className={`finding finding-${v.outcome.toLowerCase()}`}>
      <span className="findingIcon">{OUTCOME_ICON[v.outcome]}</span>
      <div>
        <p className="findingTitle">
          <span className="mono ruleId">{v.rule_id}</span> {rule?.title ?? ""}
          {v.outcome === "FAIL" && <SeverityTag severity="BLOCKING" />}
        </p>
        <p className="findingMsg">{v.message}</p>
        {rule && v.outcome !== "PASS" && <p className="findingWhy"><IconInfo size={12} /> {rule.rationale}</p>}
      </div>
    </li>
  );
}

// --------------------------------------------------------------------------------- Checks
function EvidenceList({ evidence }: { evidence: Record<string, unknown> }) {
  const entries = Object.entries(evidence ?? {}).filter(([, value]) => value !== null && value !== undefined && value !== "");
  if (!entries.length) return null;
  return (
    <dl className="evidenceList">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt>{humanize(key)}</dt>
          <dd className="mono">{Array.isArray(value) ? value.join(", ") : typeof value === "object" ? JSON.stringify(value) : String(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ChecksTab({ data, rules }: { data: CaseItem; rules: RuleIndex }) {
  const [filter, setFilter] = useState<string>("open");
  if (!data.validations.length) {
    return <EmptyState title={isRunning(data) ? "Checks are running…" : "No checks yet"}>Run the assessment to execute the rule set against this case.</EmptyState>;
  }
  const counts = OUTCOME_ORDER.reduce<Record<string, number>>((acc, o) => ({ ...acc, [o]: data.validations.filter((v) => v.outcome === o).length }), {});
  const shown = data.validations
    .filter((v) => filter === "all" || (filter === "open" ? v.outcome !== "PASS" : v.outcome === filter))
    .sort((a, b) => OUTCOME_ORDER.indexOf(a.outcome) - OUTCOME_ORDER.indexOf(b.outcome) || a.rule_id.localeCompare(b.rule_id));
  return (
    <div className="stack">
      <div className="chips">
        <button className={`chip ${filter === "open" ? "on" : ""}`} onClick={() => setFilter("open")}>Open<span className="chipCount">{data.validations.length - counts.PASS}</span></button>
        {OUTCOME_ORDER.map((o) => counts[o] > 0 && (
          <button key={o} className={`chip ${filter === o ? "on" : ""}`} onClick={() => setFilter(o)}>{OUTCOME_META[o].label}<span className="chipCount">{counts[o]}</span></button>
        ))}
        <button className={`chip ${filter === "all" ? "on" : ""}`} onClick={() => setFilter("all")}>All<span className="chipCount">{data.validations.length}</span></button>
      </div>
      <ul className="checkList">
        {shown.map((v) => {
          const rule = rules.get(v.rule_id);
          return (
            <li key={v.id} className="check">
              <details>
                <summary>
                  <span className={`checkIcon finding-${v.outcome.toLowerCase()}`}>{OUTCOME_ICON[v.outcome]}</span>
                  <span className="checkMain">
                    <span className="checkTitle"><span className="mono ruleId">{v.rule_id}</span>{rule?.title ?? v.rule_id}</span>
                    <span className="checkMsg">{v.message}</span>
                  </span>
                  <span className="checkMeta">
                    {rule && <span className="muted tiny">{rule.category}</span>}
                    <OutcomeBadge outcome={v.outcome} />
                  </span>
                </summary>
                <div className="checkBody">
                  {rule && <p><strong>Rule:</strong> {rule.description}</p>}
                  {rule && <p><strong>Why it matters:</strong> {rule.rationale}</p>}
                  <p className="row gap-sm"><strong>Severity if it fails:</strong> <SeverityTag severity={rule?.severity ?? v.severity} />
                    {rule && !rule.vendor_facing && <span className="muted tiny">Internal only: never disclosed to the vendor.</span>}</p>
                  <EvidenceList evidence={v.evidence} />
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// -------------------------------------------------------------------------- Communication
export function CommunicationTab({ data, rules, onChange }: { data: CaseItem; rules: RuleIndex; onChange: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const vendorItems = data.validations.filter((v) => (v.outcome === "FAIL" || v.outcome === "REVIEW") && rules.get(v.rule_id)?.vendor_facing);
  const internalItems = data.validations.filter((v) => (v.outcome === "FAIL" || v.outcome === "REVIEW") && rules.get(v.rule_id) && !rules.get(v.rule_id)?.vendor_facing);
  const canDraft = data.status === "PENDING" && data.processing_state === "COMPLETED" && vendorItems.length > 0;

  async function draft() {
    setBusy(true);
    try {
      await api.followUp(data.id);
      toast("good", "Follow-up draft created. Nothing was sent.");
      onChange();
    } catch (e) {
      toast("critical", e instanceof Error ? e.message : "Could not create draft");
    } finally {
      setBusy(false);
    }
  }

  async function copy(subject: string, message: string) {
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${message}`);
      toast("good", "Draft copied to clipboard.");
    } catch {
      toast("critical", "Clipboard is not available in this browser context.");
    }
  }

  return (
    <div className="stack">
      <div className="callout">
        <IconMail size={18} />
        <div>
          <p><strong>Drafts only.</strong> The system writes the follow-up; a person sends it through the approved channel.</p>
          <p className="muted small">
            {vendorItems.length} vendor-actionable item{vendorItems.length === 1 ? "" : "s"} will be included.
            {internalItems.length > 0 && ` ${internalItems.length} internal signal${internalItems.length === 1 ? "" : "s"} (duplicates, tampering, external checks) are deliberately left out.`}
          </p>
        </div>
        <button className="btn btn-primary btn-sm" disabled={!canDraft || busy} onClick={() => void draft()}>
          {busy ? <IconLoader size={14} /> : null}Draft follow-up
        </button>
      </div>
      {!canDraft && data.status === "PENDING" && (
        <p className="muted small">
          {data.processing_state !== "COMPLETED" ? "Run the assessment first." : "Nothing to ask the vendor: open items, if any, are internal review checks."}
        </p>
      )}
      {data.communications.length === 0 ? (
        <EmptyState title="No drafts yet">Drafts appear here with their full text, ready to copy.</EmptyState>
      ) : (
        [...data.communications].reverse().map((c) => (
          <article key={c.id} className="emailDraft">
            <header>
              <div>
                <p className="muted tiny">To: {data.contact_email ?? "vendor contact (not supplied)"} · {formatDateTime(c.created_at)}</p>
                <strong>{c.subject}</strong>
              </div>
              <div className="row gap-sm">
                <span className="badge tone-neutral">Draft · not sent</span>
                <button className="btn btn-ghost btn-sm" onClick={() => void copy(c.subject, c.message)}><IconCopy size={14} />Copy</button>
              </div>
            </header>
            <pre>{c.message}</pre>
          </article>
        ))
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------- Audit
const STATUS_TONE: Record<string, string> = { COMPLETED: "good", RUNNING: "info", QUEUED: "info", NEEDS_REVIEW: "warning", FAILED: "critical" };

export function AuditTab({ data }: { data: CaseItem }) {
  return (
    <ol className="timeline">
      {[...data.events].reverse().map((e) => (
        <li key={e.id} className="timelineItem">
          <span className={`logDot tone-dot-${STATUS_TONE[e.status] ?? "neutral"}`} aria-hidden />
          <div className="timelineBody">
            <p className="timelineHead">
              <strong>{humanize(e.stage)}</strong>
              <span className="muted tiny">{humanize(e.status)}</span>
              <span className="muted tiny timelineTime">{formatDateTime(e.created_at)}</span>
            </p>
            <p className="timelineMsg">{e.message}</p>
            {e.stage === "human_review" && typeof e.details?.reason === "string" && <p className="quote small">“{e.details.reason}”</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
