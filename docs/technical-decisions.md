# Technical decisions and trade-offs

## Decision 1 — Workflow orchestration

**MVP:** persisted Python stages executed through FastAPI's in-process background task.

**Reason:** the workflow is mostly a fixed sequence with a small number of branches. It is simple to inspect, test and demonstrate in a one-week case study.

**Trade-off:** an in-process task is not durable across application restarts and is not suitable for multi-instance production execution. Replace it with a durable queue/worker or Temporal after confirming customer SLAs, retries, long waits and deployment topology.

## Decision 2 — AI boundary

**MVP:** OpenAI Responses API Structured Outputs is an optional field extraction provider. The local fallback uses deterministic regex patterns only for synthetic labeled fixtures. Neither provider makes approval decisions.

**Reason:** AI is useful for unstructured documents and variable formatting. Business policy enforcement should remain deterministic and testable.

**Trade-off:** a schema-valid extraction can still be factually wrong. Evidence must be checked and business rules run independently. Refusals, incomplete responses, API errors and unsupported documents are review states—not approvals.

## Decision 3 — OCR boundary

**MVP:** PyMuPDF extracts selectable text from native PDFs. Azure AI Document Intelligence `prebuilt-layout` is an optional fallback for image-only/scanned PDFs.

**Reason:** avoid paying for OCR when the PDF already contains text; use layout-aware OCR when needed.

**Trade-off:** OCR can misread identifiers. Low quality or uncertain values must be reviewed. Provider availability and data transfer terms must be checked with the customer before sending real documents.

## Decision 4 — Relational persistence

**MVP:** SQLAlchemy with SQLite locally and PostgreSQL via `DATABASE_URL`.

**Reason:** vendor cases, document metadata, extracted fields, policy outcomes, workflow events and review decisions are relational and require traceable joins.

**Trade-off:** SQLite is local-development only. Production should use PostgreSQL with migrations, tenant isolation, backups, encryption, access controls and retention policies.

## Decision 5 — Decision model

**MVP:** the API distinguishes final `status` (`PENDING`, `APPROVED`, `REJECTED`) from system `recommendation` (`REQUEST_INFORMATION`, `MANUAL_REVIEW`, `APPROVE_RECOMMENDED`). Final approval/rejection is a reviewer action with a reason.

**Reason:** do not confuse syntactic checks or model output with legal, tax or banking verification.

**Trade-off:** some cases require manual work. This is intentional until authoritative verification and a measured operating policy exist.

## Deliberately deferred

- Global multi-country policy coverage.
- Real external company/tax registry and sanctions screening.
- Bank account ownership verification or bank account storage.
- Email sending (MVP generates a draft only).
- Production authentication, RBAC and tenant isolation.
- Durable queue, replay, distributed locking and workflow versioning.
- Document malware scanning, encrypted object storage and lifecycle controls.
- Full page/coordinate OCR provenance and extraction evaluation pipeline.
