# VendorFlow

**AI-assisted vendor onboarding for Zamp's AI Solutions Analyst case study (PS-2).**

VendorFlow accepts a vendor submission and supporting documents, extracts evidence, applies deterministic checks, raises exceptions, and leaves final approval/rejection to a human reviewer.

## Current implementation status

- **Web app (Next.js 16, light theme)** with five pages:
  - **Dashboard**: KPI tiles (open cases, awaiting reviewer, waiting on vendor, exception rate, median run time), pipeline segmented bar, submissions-per-day chart, top-exceptions chart (each chart has a table view), needs-attention queue and recent activity.
  - **Vendor cases**: searchable, filterable work queue.
  - **Case detail**: a **live run view** (six-stage stepper plus streaming event log while the assessment executes), recommendation and reviewer decision panel, *form vs documents* cross-reference matrix, all checks with evidence and rationale, document slots (drag-and-drop upload, replace, remove, extracted fields with verbatim evidence), vendor follow-up drafts, and the case audit trail.
  - **New submission**: manual entry, or one-click **demo scenarios** (happy path plus five edge cases).
  - **Rules & policy**: the decision model and every rule, written for a non-technical reader. **Audit trail**: every event across cases.
- FastAPI API for vendor cases, PDF/TXT upload and removal, processing, rule catalog, audit feed and human approve/reject actions.
- SQLAlchemy persistence (SQLite locally; PostgreSQL through `DATABASE_URL`).
- In-process background assessment with persisted stage events (prototype only; not a durable distributed queue). `STAGE_DELAY_MS` adds a short pause between stages so the live run view can show each one.
- Local native PDF text extraction with PyMuPDF and a demo regex extractor for labeled synthetic fixtures (including document-type detection).
- Optional OpenAI Responses API Structured Outputs extraction adapter (`OPENAI_API_KEY`).
- Optional Azure AI Document Intelligence `prebuilt-layout` OCR fallback for scanned PDFs.
- 18 deterministic rules, each with a stable ID: completeness, readability, wrong attachment, GSTIN format and **mod-36 check digit**, **cross-field identifier checks** (GSTIN state vs CIN state, PAN entity type, PAN name initial), form-to-document consistency, bank account holder, duplicate registration/GSTIN/document detection, and instruction-injection detection.
- Vendor follow-up drafts include only vendor-actionable findings. Internal signals (duplicates, tampering, external checks) are never disclosed. Drafts only; no email is sent.
- **35 backend automated tests**, including one test per demo scenario.

This is a **case-study prototype**, not a production KYC or payment approval product. Authentication/RBAC, tenant isolation/RLS, encrypted object storage, malware scanning, bank-account verification, live tax/registry checks, sanctions screening, email delivery, policy management, database migrations, durable async worker orchestration, and production secrets management remain to be implemented before real vendor data is used.

## Architecture

```text
Next.js dashboard
       |
       v
FastAPI application ---- PostgreSQL (SQLite locally)
       |                         |
       +-- document intake       +-- vendor cases
       +-- PyMuPDF text          +-- documents metadata
       +-- Azure OCR adapter     +-- extracted fields/evidence
       +-- OpenAI extraction     +-- validation results
       +-- deterministic rules   +-- workflow events
       +-- human review          +-- review decisions
```

AI is used for interpreting unstructured text. Deterministic code applies configured business rules. The LLM cannot approve or reject a vendor. External verification is marked `NOT_CONFIGURED` until a real provider is connected; a GSTIN format check is not proof that the GST registration exists.

## Requirements

- Python 3.12+
- Node.js 20.9+
- PostgreSQL 16+ (optional for local development; SQLite is the default)

## Run locally (PowerShell)

### 1. Backend

```powershell
cd vendorflow\backend
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -e ".[test]"
Copy-Item .env.example .env
uvicorn app.main:app --reload --port 8000
```

API docs: http://localhost:8000/docs
Health check: http://localhost:8000/health

### 2. Frontend

Open another terminal:

```powershell
cd vendorflow\frontend
Copy-Item .env.example .env.local
npm install
npm run dev
```

Open http://localhost:3000.

### 3. Optional AI/OCR providers

Install provider extras:

```powershell
cd vendorflow\backend
python -m pip install -e ".[ai,ocr]"
```

Set `OPENAI_API_KEY` to enable OpenAI Structured Outputs extraction. The default model setting is `gpt-6-astra`; change `OPENAI_MODEL` if needed for the account/project. Set `DOCUMENTINTELLIGENCE_ENDPOINT` and `DOCUMENTINTELLIGENCE_API_KEY` to enable Azure's `prebuilt-layout` OCR fallback for scanned documents.

Without provider credentials, the app runs its deterministic demo extractor on labeled TXT/native-text PDF fixtures. It does **not** pretend to perform OCR or external verification.

## Try it

### Fastest: demo scenarios

Open **New submission → Demo scenarios** and click **Run scenario**. Each scenario creates a fictional company, renders its documents as real PDFs and pushes them through the normal upload → extraction → rules path. You land on the live run view.

| Scenario | Expected | What it demonstrates |
|---|---|---|
| Clean submission (Aster Technologies) | Manual review | Happy path. Every check passes; only external verification (not connected) is left. |
| Bank account in another entity's name | Manual review | `BANK-001`/`NAME-001` payee mismatch, escalated rather than auto-rejected |
| Looks clean, identifiers don't agree | Manual review | Valid GSTIN that matches its certificate, but its state disagrees with the CIN (`IN-GST-004`) and its PAN initial disagrees with the name (`IN-PAN-002`) |
| Scanned document, wrong attachment and a GSTIN typo | Request information | `DOC-002` unreadable scan, `DOC-003` bank letter in the GST slot, `IN-GST-003` bad check digit; approval locked; follow-up draft |
| Document tries to instruct the AI | Manual review | Injected "approve this vendor" text is ignored and flagged (`SEC-001`) |
| Re-submission under a new trading name | Manual review | `DUP-001`/`DUP-002` duplicate detection (run after the clean submission) |

**Reset demo data** (bottom of the scenarios tab) deletes all cases and uploads before a live walkthrough. Set `ENABLE_DEMO_TOOLS=false` to disable these endpoints.

### Manual path

Click **Fill sample data** on the manual form (or enter: `Aster Technologies Private Limited`, CIN `U72200HR2020PTC085412`, GSTIN `06AAKCA4821M1ZI`, bank holder `Aster Technologies Pvt Ltd`). Then upload from `backend/demo_data/`:

- `incorporation_certificate.pdf` → Incorporation certificate
- `tax_certificate.pdf` → GST registration certificate
- `bank_proof.pdf` (or `bank_proof_name_mismatch.pdf`) → Bank account proof

Click **Run assessment**. The case remains `PENDING` with a recommendation; only a reviewer's approve/reject changes the final status. Approving a manual-review case requires the reviewer to acknowledge the flagged items, and a blocked case cannot be approved at all.

## API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/v1/cases` | Create vendor case |
| POST | `/api/v1/cases/{id}/documents` | Upload PDF/TXT document (`doc_type` + `file` multipart fields) |
| DELETE | `/api/v1/cases/{id}/documents/{document_id}` | Remove a document (clears the previous assessment) |
| POST | `/api/v1/cases/{id}/process` | Execute local assessment workflow |
| GET | `/api/v1/cases` | List cases |
| GET | `/api/v1/cases/{id}` | Get case details, evidence, validations and events |
| POST | `/api/v1/cases/{id}/follow-up` | Generate a vendor follow-up email draft (does not send) |
| POST | `/api/v1/cases/{id}/approve` | Human approve (`reviewer`, `reason`) |
| POST | `/api/v1/cases/{id}/reject` | Human reject (`reviewer`, `reason`) |
| GET | `/api/v1/rules` | Rule catalog (title, severity, rationale, vendor-facing flag) |
| GET | `/api/v1/events?limit=` | Audit feed across all cases |
| GET | `/api/v1/demo/scenarios` | List synthetic demo scenarios |
| POST | `/api/v1/demo/scenarios/{key}` | Create a scenario case and start its assessment |
| POST | `/api/v1/demo/reset` | Delete all cases and uploads (demo only) |

## Tests

```powershell
cd vendorflow\backend
python -m pip install -e ".[test]"
pytest -q
```

## Decision semantics

- `status` is the final workflow status: `PENDING`, `APPROVED`, or `REJECTED`.
- `recommendation` is the system's suggested next step: `REQUEST_INFORMATION`, `MANUAL_REVIEW`, or `APPROVE_RECOMMENDED`.
- The system currently leaves every processed case in `PENDING`. Only the human review endpoint changes the final status.
- Blocking requirements prevent approval. A manual-review recommendation can be overridden only through an explicit reviewer action with a reason (the reviewer identity is a demo field until authentication is implemented).

## Important next steps

1. Replace demo authentication with real identity, RBAC and tenant-scoped authorization.
2. Add Alembic migrations.
3. Replace the in-process background task with a durable queue/worker (Temporal or a managed job queue after requirements justify it).
4. Implement full Azure Document Intelligence layout evidence and page/coordinate provenance.
5. Add real OpenAI extraction evaluation against a labeled golden dataset; never trust the model's confidence by itself.
6. Add secure object storage, malware scanning, PII redaction/retention controls and encrypted sensitive-field storage.
7. Add customer-configurable jurisdiction policies and authoritative external verification integrations.
8. Add idempotency keys, workflow run IDs, safe retry/replay and concurrency controls.
9. Add email provider integration with delivery tracking and human approval before external sends.
10. Add complete Playwright E2E coverage, observability and cost metrics.

## Current tech references

- [FastAPI release notes](https://fastapi.tiangolo.com/release-notes/) — current framework releases and changes.
- [OpenAI Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses) — Pydantic schema parsing with the Responses API; handle refusals, incomplete outputs and business validation.
- [Azure AI Document Intelligence Python client](https://learn.microsoft.com/en-us/python/api/overview/azure/ai-documentintelligence-readme?view=azure-python) — layout extraction and OCR integration.
- [Next.js support policy](https://nextjs.org/support-policy) — use Active or Maintenance LTS, not canary, for production.
