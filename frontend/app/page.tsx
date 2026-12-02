"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";

type DocumentItem = { id: number; doc_type: string; original_filename: string; extraction_status: string };
type Validation = { id: number; rule_id: string; severity: string; outcome: string; message: string };
type EventItem = { id: number; stage: string; status: string; message: string; created_at: string };
type ExtractedField = { id: number; document_id: number; field_name: string; value: string; evidence: string; confidence: number };
type Communication = { id: number; channel: string; subject: string; message: string; delivery_status: string };
type CaseItem = {
  id: number; vendor_name: string; country: string; registration_number: string | null;
  gstin: string | null; bank_account_holder: string | null; contact_email: string | null;
  status: string; processing_state: string; recommendation: string | null; recommendation_reason: string | null;
  documents: DocumentItem[]; validations: Validation[]; events: EventItem[]; extracted_fields: ExtractedField[]; communications: Communication[];
};

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";
const DOC_TYPES = [
  ["incorporation_certificate", "Incorporation certificate"],
  ["tax_certificate", "Tax registration certificate"],
  ["bank_proof", "Bank proof"],
  ["address_proof", "Address proof (optional)"],
];

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, init);
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.detail ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export default function Home() {
  const [cases, setCases] = useState<CaseItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [vendorName, setVendorName] = useState("Aster Technologies Private Limited");
  const [gstin, setGstin] = useState("06ABCDE1234F1Z5");
  const [registration, setRegistration] = useState("U12345HR2020PTC123456");
  const [email, setEmail] = useState("accounts@example.com");
  const [reviewer, setReviewer] = useState("Procurement reviewer");

  const refresh = useCallback(async () => {
    try {
      const rows = await request<CaseItem[]>("/cases");
      setCases(rows);
      setSelectedId((current) => current ?? rows[0]?.id ?? null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not connect to API");
    }
  }, []);

  useEffect(() => {
    let active = true;
    request<CaseItem[]>("/cases")
      .then((rows) => {
        if (!active) return;
        setCases(rows);
        setSelectedId((current) => current ?? rows[0]?.id ?? null);
      })
      .catch((error) => {
        if (!active) return;
        setNotice(error instanceof Error ? error.message : "Could not connect to API");
      });
    return () => {
      active = false;
    };
  }, []);
  const selected = useMemo(() => cases.find((item) => item.id === selectedId) ?? null, [cases, selectedId]);
  const counts = useMemo(() => ({
    total: cases.length,
    pending: cases.filter((x) => x.status === "PENDING").length,
    approved: cases.filter((x) => x.status === "APPROVED").length,
    rejected: cases.filter((x) => x.status === "REJECTED").length,
  }), [cases]);

  async function createCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setNotice("");
    try {
      const created = await request<CaseItem>("/cases", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendor_name: vendorName, country: "IN", registration_number: registration, gstin, contact_email: email }),
      });
      setSelectedId(created.id); setNotice(`Created vendor case #${created.id}. Upload its documents next.`); await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Create failed"); }
    finally { setBusy(false); }
  }

  async function uploadDocument(docType: string, file?: File) {
    if (!selected || !file) return;
    setBusy(true); setNotice("");
    try {
      const form = new FormData(); form.append("doc_type", docType); form.append("file", file);
      await request<CaseItem>(`/cases/${selected.id}/documents`, { method: "POST", body: form });
      setNotice(`${file.name} uploaded.`); await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Upload failed"); }
    finally { setBusy(false); }
  }

  async function runProcess() {
    if (!selected) return; setBusy(true); setNotice("Assessment queued. Watching workflow stages…");
    try {
      await request<CaseItem>(`/cases/${selected.id}/process`, { method: "POST" });
      let latest: CaseItem | null = null;
      for (let attempt = 0; attempt < 120; attempt += 1) {
        latest = await request<CaseItem>(`/cases/${selected.id}`);
        setCases((current) => current.map((item) => item.id === latest!.id ? latest! : item));
        if (latest.processing_state === "COMPLETED" || latest.processing_state === "FAILED") break;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      setNotice(latest?.processing_state === "COMPLETED" ? "Assessment completed. Review the stage log and rule outcomes." : latest?.processing_state === "FAILED" ? "Assessment failed. Inspect the workflow activity." : "Assessment is still running. Refresh the case to see its latest state.");
      await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Processing failed"); }
    finally { setBusy(false); }
  }

  async function createFollowUp() {
    if (!selected) return; setBusy(true);
    try {
      await request<Communication>(`/cases/${selected.id}/follow-up`, { method: "POST" });
      setNotice("Follow-up draft created. No email was sent."); await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not create draft"); }
    finally { setBusy(false); }
  }

  async function review(decision: "approve" | "reject") {
    if (!selected) return;
    const reason = window.prompt(`Reason for ${decision}:`);
    if (!reason) return;
    setBusy(true);
    try {
      await request<CaseItem>(`/cases/${selected.id}/${decision}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewer, reason }),
      });
      setNotice(`Case ${decision}d.`); await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Review action failed"); }
    finally { setBusy(false); }
  }

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand"><span className="brandMark">V</span><div><strong>VendorFlow</strong><small>AI-assisted onboarding operations</small></div></div>
        <div className="topbarRight"><span className="liveDot"/> Local demo environment <button className="ghost" onClick={() => void refresh()}>Refresh</button></div>
      </header>
      <section className="intro"><div><p className="eyebrow">PROCUREMENT WORKSPACE / INDIA</p><h1>Vendor onboarding</h1><p className="subhead">Review submissions, inspect evidence and move each case forward with an explainable workflow.</p></div><div className="introTag">Human approval required</div></section>
      {notice && <div className="notice" role="status">{notice}</div>}
      <section className="metrics">
        <Metric label="Total submissions" value={counts.total} detail="All vendor cases" />
        <Metric label="Pending review" value={counts.pending} detail="Need action" />
        <Metric label="Approved" value={counts.approved} detail="Reviewer-approved" />
        <Metric label="Rejected" value={counts.rejected} detail="Reviewer-rejected" />
      </section>
      <section className="mainGrid">
        <aside className="panel queuePanel">
          <div className="panelHeader"><div><p className="eyebrow">WORK QUEUE</p><h2>Recent submissions</h2></div><span className="countPill">{cases.length}</span></div>
          <div className="caseList">{cases.map((item) => <button key={item.id} className={`caseRow ${selectedId === item.id ? "active" : ""}`} onClick={() => setSelectedId(item.id)}><div className="caseAvatar">{item.vendor_name.slice(0, 1).toUpperCase()}</div><div className="caseMain"><strong>{item.vendor_name}</strong><small>VF-{String(item.id).padStart(4, "0")} · {item.country}</small></div><Status status={item.status}/></button>)}{cases.length === 0 && <div className="empty">No submissions yet. Create a vendor case to begin.</div>}</div>
          <div className="createBox"><p className="eyebrow">NEW SUBMISSION</p><h3>Create vendor case</h3><form onSubmit={createCase} className="formStack">
            <label>Legal company name<input value={vendorName} onChange={(e) => setVendorName(e.target.value)} required minLength={2}/></label>
            <label>Company registration number<input value={registration} onChange={(e) => setRegistration(e.target.value)}/></label>
            <label>GSTIN<input value={gstin} onChange={(e) => setGstin(e.target.value)}/></label>
            <label>Contact email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)}/></label>
            <button className="primary" disabled={busy}>Create submission</button>
          </form></div>
        </aside>
        <section className="detailColumn">
          {selected ? <>
            <div className="panel detailPanel"><div className="detailTop"><div><p className="eyebrow">CASE VF-{String(selected.id).padStart(4, "0")}</p><h2>{selected.vendor_name}</h2><p className="muted">{selected.country} · Registration {selected.registration_number || "not supplied"}</p></div><div className="statusStack"><Status status={selected.status}/><span className={`processingState ${selected.processing_state.toLowerCase()}`}>{selected.processing_state.replaceAll("_", " ")}</span></div></div>
              <div className="recommendation"><div><p className="eyebrow">SYSTEM RECOMMENDATION</p><strong>{selected.recommendation || "Not processed"}</strong><p>{selected.recommendation_reason || "Upload documents and run the assessment."}</p></div></div>
              <div className="uploadArea"><div><h3>Supporting documents</h3><p className="muted">PDF or TXT · max 15 MB each · local demo parser</p></div><div className="uploadGrid">{DOC_TYPES.map(([value, label]) => <label key={value} className="uploadTile"><span>{label}</span><input type="file" accept=".pdf,.txt" disabled={busy || selected.status !== "PENDING" || selected.processing_state === "QUEUED" || selected.processing_state === "RUNNING"} onChange={(e) => void uploadDocument(value, e.target.files?.[0])}/></label>)}</div>{selected.documents.length > 0 && <div className="uploadedDocs">{selected.documents.map((doc) => <div key={doc.id}><span>{doc.original_filename}</span><small>{doc.doc_type.replaceAll("_", " ")} · {doc.extraction_status}</small></div>)}</div>}<div className="actions"><button className="primary" onClick={() => void runProcess()} disabled={busy || selected.status !== "PENDING" || selected.processing_state === "QUEUED" || selected.processing_state === "RUNNING"}>Run assessment</button><span className="muted">Assessment never directly approves a vendor.</span></div></div>
              <div className="sectionBlock"><h3>Extracted evidence</h3>{selected.extracted_fields.length ? <div className="evidenceGrid">{selected.extracted_fields.map((field) => <div className="evidenceCard" key={field.id}><span>{field.field_name.replaceAll("_", " ")}</span><strong>{field.value}</strong><small>Document #{field.document_id} · Evidence: {field.evidence || "No verbatim snippet returned"}</small></div>)}</div> : <div className="empty compact">No fields extracted yet. Upload labeled demo documents and run the assessment.</div>}</div>
              <div className="sectionBlock"><h3>Validation results</h3>{selected.validations.length ? <div className="validationList">{selected.validations.map((v) => <div className="validationRow" key={v.id}><span className={`severity ${v.severity.toLowerCase()}`}>{v.severity}</span><div><strong>{v.rule_id}</strong><p>{v.message}</p></div><span className="outcome">{v.outcome}</span></div>)}</div> : <div className="empty compact">Run the assessment to see rule outcomes and evidence.</div>}</div>
              <div className="sectionBlock"><div className="sectionHeading"><h3>Vendor communication</h3><button className="outlineSmall" onClick={() => void createFollowUp()} disabled={busy || selected.status !== "PENDING"}>Generate draft</button></div>{selected.communications.length ? selected.communications.map((item) => <div className="communicationCard" key={item.id}><div className="communicationMeta"><strong>{item.subject}</strong><span>{item.delivery_status} · not sent</span></div><pre>{item.message}</pre><button className="ghost" onClick={() => void navigator.clipboard.writeText(`${item.subject}\n\n${item.message}`)}>Copy draft</button></div>) : <div className="empty compact">No follow-up drafted yet.</div>}</div>
              <div className="sectionBlock"><h3>Workflow activity</h3><div className="timeline">{selected.events.map((e) => <div className="timelineItem" key={e.id}><span className="timelineDot"/><div><strong>{e.stage.replaceAll("_", " ")}</strong><span className="eventState">{e.status}</span><p>{e.message}</p></div></div>)}{selected.events.length === 0 && <div className="empty compact">No events yet.</div>}</div></div>
              {selected.status === "PENDING" && selected.recommendation && <div className="reviewBox"><div><p className="eyebrow">HUMAN REVIEW</p><h3>Record a reviewer decision</h3><p className="muted">Demo reviewer identity only; authentication and real role enforcement are not implemented yet.</p><input value={reviewer} onChange={(e) => setReviewer(e.target.value)} aria-label="Reviewer name"/></div><div className="actions"><button className="secondary" disabled={busy || selected.recommendation === "REQUEST_INFORMATION"} onClick={() => void review("approve")}>Approve case</button><button className="danger" disabled={busy} onClick={() => void review("reject")}>Reject case</button></div></div>}
            </div>
          </> : <div className="panel emptyState"><div className="emptyIcon">↗</div><h2>Select a vendor case</h2><p>Create a submission or select one from the work queue.</p></div>}
        </section>
      </section>
      <footer>VendorFlow prototype · Synthetic data only · External tax, registry and bank checks are not configured</footer>
    </main>
  );
}

function Metric({ label, value, detail }: { label: string; value: number; detail: string }) {
  return <div className="metric panel"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>;
}
function Status({ status }: { status: string }) {
  return <span className={`status ${status.toLowerCase()}`}>{status}</span>;
}
