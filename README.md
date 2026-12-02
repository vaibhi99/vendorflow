# VendorFlow

**AI-assisted vendor onboarding for Zamp's AI Solutions Analyst case study (PS-2).**

VendorFlow accepts a vendor submission and supporting documents, extracts evidence, applies deterministic checks, raises exceptions, and leaves final approval/rejection to a human reviewer.

## Current implementation status

The repository contains a runnable starter slice:

- FastAPI API for vendor cases, PDF/TXT document upload, processing, case listing and human approve/reject actions.
- SQLAlchemy persistence (SQLite locally; PostgreSQL through `DATABASE_URL`).
- In-process background assessment with persisted stage events and dashboard polling (prototype only; not a durable distributed queue).
- Local native PDF text extraction with PyMuPDF and a demo regex extractor for labeled synthetic fixtures.
- Optional OpenAI Responses API Structured Outputs extraction adapter (`OPENAI_API_KEY`).
- Optional Azure AI Document Intelligence `prebuilt-layout` OCR fallback for scanned PDFs.
- Deterministic India GSTIN *format* check, required-document check, normalized-name comparison, form-to-document tax/registration consistency checks, and exact registration/GSTIN duplicate checks.
- Persisted extracted fields with document ID and verbatim evidence, validations and workflow events.
- Deterministic vendor follow-up draft generation (draft only; no email is sent).
- Next.js dashboard with case queue, submission creation, document uploads, processing, evidence, validation, activity and reviewer actions.
- Smoke-tested end-to-end API path; **13 backend automated tests passed** in the build environment. The frontend scaffold is present, but its dependency installation/build has not yet been verified because package installation timed out in the build environment.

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

Set `OPENAI_API_KEY` to enable OpenAI Structured Outputs extraction. The current default model setting is `gpt-6-astra`; change `OPENAI_MODEL` if needed for the account/project. Set `DOCUMENTINTELLIGENCE_ENDPOINT` and `DOCUMENTINTELLIGENCE_API_KEY` to enable Azure's `prebuilt-layout` OCR fallback for scanned documents.

Without provider credentials, the app runs its deterministic demo extractor on labeled TXT/native-text PDF fixtures. It does **not** pretend to perform OCR or external verification.

## Try the happy path

From the UI, create a case with these values:

- Legal name: `Aster Technologies Private Limited`
- Country: `IN`
- Registration number: `U12345HR2020PTC123456`
- GSTIN: `06ABCDE1234F1Z5`
- Bank account holder: `Aster Technologies Pvt Ltd`
- Contact email: `accounts@example.com`

Upload the three files from `backend/demo_data/` with these document types:

- `incorporation_certificate.pdf` → Incorporation certificate
- `tax_certificate.pdf` → Tax registration certificate
- `bank_proof.pdf` → Bank proof

Click **Run assessment**. The case should remain `PENDING` with a `MANUAL_REVIEW` recommendation because external verification is not configured. The dashboard polls the assessment state and refreshes the persisted stage timeline while the local background task runs. Inspect evidence, validations and workflow activity, then approve with a reviewer reason. That is intentional: the app must not label a vendor externally verified or auto-approve it.

To test the missing-document edge case, create another case and process it without uploading the three required document types. It should return `REQUEST_INFORMATION` and block approval.

## API endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/v1/cases` | Create vendor case |
| POST | `/api/v1/cases/{id}/documents` | Upload PDF/TXT document (`doc_type` + `file` multipart fields) |
| POST | `/api/v1/cases/{id}/process` | Execute local assessment workflow |
| GET | `/api/v1/cases` | List cases |
| GET | `/api/v1/cases/{id}` | Get case details, evidence, validations and events |
| POST | `/api/v1/cases/{id}/follow-up` | Generate a vendor follow-up email draft (does not send) |
| POST | `/api/v1/cases/{id}/approve` | Human approve (`reviewer`, `reason`) |
| POST | `/api/v1/cases/{id}/reject` | Human reject (`reviewer`, `reason`) |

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
