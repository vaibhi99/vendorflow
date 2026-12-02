"use client";

import { useState } from "react";
import { IconCheck, IconLoader, IconUser, IconX } from "@/components/icons";
import { Badge, Card, RecommendationBadge, useToast } from "@/components/ui";
import { api, type CaseItem } from "@/lib/api";
import { formatDateTime, isRunning, RECOMMENDATION_META } from "@/lib/domain";
import { useStoredState } from "@/lib/hooks";

export function DecisionPanel({ data, onChange, onShowChecks }: {
  data: CaseItem; onChange: (next: CaseItem) => void; onShowChecks: () => void;
}) {
  const toast = useToast();
  const [reviewer, setReviewer] = useStoredState("vendorflow.reviewer", "");
  const [reason, setReason] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);

  const finalReview = data.reviews.at(-1);
  if (data.status !== "PENDING" && finalReview) {
    return (
      <Card title="Decision recorded">
        <div className="decisionDone">
          <Badge tone={data.status === "APPROVED" ? "good" : "critical"}>{data.status === "APPROVED" ? "Approved" : "Rejected"}</Badge>
          <p className="quote">“{finalReview.reason}”</p>
          <p className="muted small"><IconUser size={12} /> {finalReview.reviewer} · {formatDateTime(finalReview.created_at)}</p>
          <p className="muted small">System recommendation at the time: <strong>{RECOMMENDATION_META[data.recommendation ?? ""]?.label ?? "n/a"}</strong></p>
        </div>
      </Card>
    );
  }

  const running = isRunning(data);
  const blocked = data.recommendation === "REQUEST_INFORMATION" || data.recommendation === "PROCESSING_FAILED";
  const failures = data.validations.filter((v) => v.outcome === "FAIL").length;
  const reviews = data.validations.filter((v) => v.outcome === "REVIEW").length;
  const unverified = data.validations.filter((v) => v.outcome === "NOT_CONFIGURED").length;
  // Everything a person must cover before approving: review flags plus checks the system could not perform.
  const toAcknowledge = reviews + unverified;
  const needsAck = data.recommendation === "MANUAL_REVIEW" && toAcknowledge > 0;
  const formReady = reviewer.trim().length >= 2 && reason.trim().length >= 3;
  const meta = data.recommendation ? RECOMMENDATION_META[data.recommendation] : null;

  async function decide(decision: "approve" | "reject") {
    setBusy(decision);
    try {
      const next = await api.decide(data.id, decision, reviewer.trim(), reason.trim());
      onChange(next);
      toast(decision === "approve" ? "good" : "critical", `Case ${decision === "approve" ? "approved" : "rejected"} and recorded in the audit trail.`);
      setReason("");
    } catch (e) {
      toast("critical", e instanceof Error ? e.message : "Could not record the decision");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card title="Recommendation" className={`decisionCard ${meta ? `accent-${meta.tone}` : ""}`}>
      {!data.recommendation ? (
        <p className="muted">{running ? "Assessment in progress…" : "Run the assessment to get a recommendation. The system recommends; a person decides."}</p>
      ) : (
        <>
          <div className="recHead">
            <RecommendationBadge value={data.recommendation} />
          </div>
          <p className="recHint">{meta?.hint}</p>
          <ul className="tally">
            <li><span className="tallyNum textCritical">{failures}</span> blocking</li>
            <li><span className="tallyNum textWarning">{reviews}</span> to review</li>
            <li><span className="tallyNum">{unverified}</span> not verifiable</li>
          </ul>
          {(failures > 0 || reviews > 0) && <button className="linkButton" onClick={onShowChecks}>See the flagged checks →</button>}

          <div className="reviewForm">
            <p className="sectionLabel">Reviewer decision</p>
            <label className="field">
              <span>Your name</span>
              <input value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="e.g. Priya Sharma" />
            </label>
            <label className="field">
              <span>Reason <em>*</em></span>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3}
                placeholder={blocked ? "e.g. Vendor withdrew the application" : "e.g. Confirmed group treasury account via signed parent-company letter"} />
            </label>
            {needsAck && (
              <label className="checkbox">
                <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
                <span>
                  I have reviewed the {toAcknowledge} open item{toAcknowledge === 1 ? "" : "s"}
                  {unverified > 0 ? `, including ${unverified === 1 ? "the check" : "checks"} the system could not verify,` : ""} and the evidence supports approval.
                </span>
              </label>
            )}
            {blocked && <p className="lockNote">Approval is locked until the blocking items are resolved and the case is re-assessed. You can still reject.</p>}
            <div className="decisionButtons">
              <button className="btn btn-danger" disabled={running || !formReady || busy !== null} onClick={() => void decide("reject")}>
                {busy === "reject" ? <IconLoader size={14} /> : <IconX size={14} />}Reject
              </button>
              <button className="btn btn-success" disabled={running || blocked || !formReady || (needsAck && !acknowledged) || busy !== null} onClick={() => void decide("approve")}>
                {busy === "approve" ? <IconLoader size={14} /> : <IconCheck size={14} />}Approve
              </button>
            </div>
            <p className="muted tiny">Demo identity only; authentication and role enforcement are not implemented.</p>
          </div>
        </>
      )}
    </Card>
  );
}
