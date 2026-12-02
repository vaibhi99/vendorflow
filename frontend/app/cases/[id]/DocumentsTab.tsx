"use client";

import { useRef, useState } from "react";
import { IconFile, IconLoader, IconTrash, IconUpload } from "@/components/icons";
import { Badge, useToast } from "@/components/ui";
import { api, type CaseItem, type DocumentItem } from "@/lib/api";
import { DOC_TYPES, docLabel, humanize, isRunning, type Tone } from "@/lib/domain";

const EXTRACTION_META: Record<string, { label: string; tone: Tone }> = {
  NOT_PROCESSED: { label: "Not read yet", tone: "neutral" },
  EXTRACTED: { label: "Read", tone: "good" },
  LOW_TEXT_NEEDS_OCR: { label: "Unreadable scan", tone: "serious" },
  FAILED: { label: "Could not open", tone: "critical" },
  PROVIDER_ERROR: { label: "Extractor error", tone: "critical" },
};

const FIELD_LABEL: Record<string, string> = {
  legal_name: "Legal name",
  registration_number: "Registration number",
  gstin: "GSTIN",
  account_holder: "Account holder",
  document_type: "Reads as",
};

export function DocumentsTab({ data, onChange }: { data: CaseItem; onChange: (next: CaseItem) => void }) {
  const locked = data.status !== "PENDING" || isRunning(data);
  return (
    <div className="stack">
      <p className="muted small">
        PDF or TXT, up to 15 MB. Native PDF text is read locally; scanned images need the OCR provider. Changing documents clears the previous assessment.
      </p>
      {DOC_TYPES.map((slot) => (
        <DocSlot key={slot.value} slot={slot} data={data} docs={data.documents.filter((d) => d.doc_type === slot.value)} locked={locked} onChange={onChange} />
      ))}
    </div>
  );
}

function DocSlot({ slot, data, docs, locked, onChange }: {
  slot: (typeof DOC_TYPES)[number]; data: CaseItem; docs: DocumentItem[]; locked: boolean; onChange: (next: CaseItem) => void;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function upload(file: File | undefined) {
    if (!file || locked) return;
    setBusy(true);
    try {
      onChange(await api.upload(data.id, slot.value, file));
      toast("good", `${file.name} attached as ${slot.label.toLowerCase()}.`);
    } catch (e) {
      toast("critical", e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove(doc: DocumentItem) {
    setBusy(true);
    try {
      onChange(await api.removeDocument(data.id, doc.id));
      toast("neutral", `${doc.original_filename} removed.`);
    } catch (e) {
      toast("critical", e instanceof Error ? e.message : "Could not remove document");
    } finally {
      setBusy(false);
    }
  }

  const missing = slot.required && docs.length === 0;
  return (
    <section
      className={`docSlot ${dragging ? "dragging" : ""} ${missing ? "missing" : ""}`}
      onDragOver={(e) => { if (!locked) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void upload(e.dataTransfer.files?.[0]); }}
    >
      <header className="docSlotHead">
        <div>
          <h3>{slot.label}</h3>
          <span className="muted small">{slot.required ? "Required" : "Optional"}</span>
        </div>
        <div className="row gap-sm">
          {missing && <Badge tone="serious">Missing</Badge>}
          <input ref={input} type="file" accept=".pdf,.txt,application/pdf,text/plain" hidden onChange={(e) => void upload(e.target.files?.[0])} />
          <button className="btn btn-secondary btn-sm" disabled={locked || busy} onClick={() => input.current?.click()}>
            {busy ? <IconLoader size={14} /> : <IconUpload size={14} />}{docs.length ? "Add file" : "Upload"}
          </button>
        </div>
      </header>
      {docs.length === 0 ? (
        <p className="dropHint">{locked ? "No file attached." : "Drop a file here or use Upload."}</p>
      ) : (
        <ul className="docList">
          {docs.map((doc) => {
            const meta = EXTRACTION_META[doc.extraction_status] ?? { label: humanize(doc.extraction_status), tone: "neutral" as Tone };
            const fields = data.extracted_fields.filter((f) => f.document_id === doc.id);
            const detected = fields.find((f) => f.field_name === "document_type");
            return (
              <li key={doc.id} className="docItem">
                <div className="docRow">
                  <IconFile size={16} />
                  <div className="docName">
                    <strong>{doc.original_filename}</strong>
                    <span className="muted tiny mono" title={doc.sha256}>sha256 {doc.sha256.slice(0, 12)}…</span>
                  </div>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  {detected && detected.value !== doc.doc_type && <Badge tone="critical">Reads as {docLabel(detected.value).toLowerCase()}</Badge>}
                  <button className="iconButton" aria-label={`Remove ${doc.original_filename}`} title="Remove" disabled={locked || busy} onClick={() => void remove(doc)}>
                    <IconTrash size={15} />
                  </button>
                </div>
                {fields.filter((f) => f.field_name !== "document_type").length > 0 && (
                  <table className="fieldTable">
                    <tbody>
                      {fields.filter((f) => f.field_name !== "document_type").map((f) => (
                        <tr key={f.id}>
                          <th>{FIELD_LABEL[f.field_name] ?? humanize(f.field_name)}</th>
                          <td className={f.field_name === "gstin" || f.field_name === "registration_number" ? "mono" : ""}>{f.value}</td>
                          <td className="evidence">{f.evidence ? <q>{f.evidence}</q> : <span className="muted">no verbatim snippet</span>}</td>
                          <td className="num muted tiny">{f.confidence != null ? `${Math.round(f.confidence * 100)}%` : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
