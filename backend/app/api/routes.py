import hashlib
import shutil
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    UploadFile,
    status,
)
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.db.session import SessionLocal, get_db
from app.models.entities import (
    Communication,
    Document,
    ExtractedField,
    ReviewDecision,
    ValidationResult,
    VendorCase,
    WorkflowEvent,
)
from app.schemas.vendor import (
    ActivityOut,
    CommunicationOut,
    ReviewRequest,
    RuleOut,
    ScenarioOut,
    VendorCreate,
    VendorOut,
)
from app.services.demo_scenarios import SCENARIOS, SCENARIOS_BY_KEY, render_pdf
from app.services.validation import DOC_LABELS, RULES, VENDOR_FACING_RULES
from app.workflows.runner import run_onboarding

router = APIRouter(prefix="/api/v1", tags=["vendor onboarding"])
ALLOWED_EXTENSIONS = {".pdf", ".txt"}
ALLOWED_DOC_TYPES = set(DOC_LABELS)
# A run with no new event for this long is treated as abandoned (e.g. the API restarted mid-run).
STALE_RUN_AFTER = timedelta(minutes=2)

_CASE_LOAD_OPTIONS = (
    selectinload(VendorCase.documents), selectinload(VendorCase.validations),
    selectinload(VendorCase.events), selectinload(VendorCase.reviews), selectinload(VendorCase.extracted_fields),
    selectinload(VendorCase.communications),
)


def load_case(db: Session, case_id: int) -> VendorCase:
    case = db.scalar(select(VendorCase).options(*_CASE_LOAD_OPTIONS).where(VendorCase.id == case_id)
                     .execution_options(populate_existing=True))
    if not case:
        raise HTTPException(status_code=404, detail="Vendor case not found")
    return case


def _aware(value: datetime) -> datetime:
    # SQLite drops tzinfo; values are always written in UTC.
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def _run_is_stale(db: Session, case: VendorCase) -> bool:
    last = db.scalar(select(func.max(WorkflowEvent.created_at)).where(WorkflowEvent.vendor_case_id == case.id))
    return last is None or datetime.now(UTC) - _aware(last) > STALE_RUN_AFTER


def _ensure_editable(db: Session, case: VendorCase) -> None:
    if case.status != "PENDING":
        raise HTTPException(status_code=409, detail="Documents cannot be changed after a case is finalized.")
    if case.processing_state in {"QUEUED", "RUNNING"} and not _run_is_stale(db, case):
        raise HTTPException(status_code=409, detail="Wait for the current assessment to finish before changing documents.")


def _invalidate_assessment(db: Session, case: VendorCase) -> None:
    """Any document change makes the previous assessment stale: clear it rather than show outdated results."""
    db.execute(delete(ValidationResult).where(ValidationResult.vendor_case_id == case.id))
    db.execute(delete(ExtractedField).where(ExtractedField.vendor_case_id == case.id))
    case.recommendation = None
    case.recommendation_reason = None
    case.processing_state = "IDLE"


def store_document(db: Session, case: VendorCase, doc_type: str, filename: str, content: bytes) -> Document:
    if doc_type not in ALLOWED_DOC_TYPES:
        raise HTTPException(status_code=422, detail=f"doc_type must be one of: {', '.join(sorted(ALLOWED_DOC_TYPES))}")
    suffix = Path(filename or "").suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=415, detail="Only PDF and TXT files are accepted.")
    if len(content) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"File exceeds the {settings.max_upload_mb} MB upload limit.")
    if not content:
        raise HTTPException(status_code=400, detail="The file is empty.")
    if suffix == ".pdf" and not content[:1024].lstrip().startswith(b"%PDF-"):
        raise HTTPException(status_code=415, detail="File extension is PDF but the content does not look like a PDF.")
    digest = hashlib.sha256(content).hexdigest()
    duplicate = db.scalar(select(Document).where(Document.vendor_case_id == case.id, Document.sha256 == digest))
    if duplicate:
        raise HTTPException(status_code=409, detail=f"This exact file is already attached as {duplicate.original_filename}.")
    safe_name = Path(filename or "document").name.replace("..", "_")[:200]
    folder = Path(settings.upload_dir) / str(case.id)
    folder.mkdir(parents=True, exist_ok=True)
    destination = folder / f"{uuid.uuid4().hex}_{safe_name}"
    destination.write_bytes(content)
    document = Document(vendor_case_id=case.id, doc_type=doc_type, original_filename=safe_name,
                        storage_path=str(destination), sha256=digest)
    db.add(document)
    _invalidate_assessment(db, case)
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="document_upload", status="COMPLETED",
                         message=f"Uploaded {safe_name} as {DOC_LABELS[doc_type]}.",
                         details={"doc_type": doc_type, "sha256": digest}))
    return document


def _queue_assessment(db: Session, case: VendorCase, background_tasks: BackgroundTasks) -> None:
    case.processing_state = "QUEUED"
    case.recommendation = None
    case.recommendation_reason = None
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="workflow", status="QUEUED",
                         message="Assessment queued for background execution."))
    db.commit()
    background_tasks.add_task(_run_case_background, case.id)


@router.post("/cases", response_model=VendorOut, status_code=status.HTTP_201_CREATED)
def create_case(payload: VendorCreate, db: Session = Depends(get_db)):
    case = VendorCase(**payload.model_dump())
    db.add(case)
    db.flush()
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="intake", status="COMPLETED",
                         message="Vendor submission received."))
    db.commit()
    return load_case(db, case.id)


@router.post("/cases/{case_id}/documents", response_model=VendorOut)
async def upload_document(
    case_id: int,
    doc_type: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    case = load_case(db, case_id)
    _ensure_editable(db, case)
    content = await file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    store_document(db, case, doc_type, file.filename or "", content)
    db.commit()
    return load_case(db, case_id)


@router.delete("/cases/{case_id}/documents/{document_id}", response_model=VendorOut)
def delete_document(case_id: int, document_id: int, db: Session = Depends(get_db)):
    case = load_case(db, case_id)
    _ensure_editable(db, case)
    document = next((doc for doc in case.documents if doc.id == document_id), None)
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found on this case.")
    Path(document.storage_path).unlink(missing_ok=True)
    name = document.original_filename
    case.documents.remove(document)
    _invalidate_assessment(db, case)
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="document_upload", status="REMOVED",
                         message=f"Removed {name}.", details={"document_id": document_id}))
    db.commit()
    return load_case(db, case_id)


def _run_case_background(case_id: int) -> None:
    db = SessionLocal()
    try:
        case = db.scalar(select(VendorCase).where(VendorCase.id == case_id))
        if case is None or case.status != "PENDING":
            return
        case.processing_state = "RUNNING"
        db.add(WorkflowEvent(vendor_case_id=case.id, stage="workflow", status="RUNNING",
                             message="Assessment worker started."))
        db.commit()
        run_onboarding(db, case)
        case.processing_state = "COMPLETED"
        db.add(WorkflowEvent(vendor_case_id=case.id, stage="workflow", status="COMPLETED",
                             message="Assessment completed."))
        db.commit()
    except Exception as exc:
        db.rollback()
        case = db.scalar(select(VendorCase).where(VendorCase.id == case_id))
        if case is not None:
            case.processing_state = "FAILED"
            case.recommendation = "PROCESSING_FAILED"
            case.recommendation_reason = "An internal processing error occurred. Inspect server logs and retry after resolving it."
            db.add(WorkflowEvent(vendor_case_id=case.id, stage="workflow", status="FAILED",
                                 message="Assessment failed; no approval was produced.",
                                 details={"error_type": type(exc).__name__}))
            db.commit()
    finally:
        db.close()


@router.post("/cases/{case_id}/process", response_model=VendorOut, status_code=status.HTTP_202_ACCEPTED)
def process_case(case_id: int, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    case = load_case(db, case_id)
    if case.status in {"APPROVED", "REJECTED"}:
        raise HTTPException(status_code=409, detail="Finalized cases cannot be reprocessed. Create a new submission revision.")
    if case.processing_state in {"QUEUED", "RUNNING"} and not _run_is_stale(db, case):
        return case
    _queue_assessment(db, case, background_tasks)
    return load_case(db, case.id)


@router.get("/cases", response_model=list[VendorOut])
def list_cases(db: Session = Depends(get_db)):
    return db.scalars(select(VendorCase).options(*_CASE_LOAD_OPTIONS)
                      .order_by(VendorCase.created_at.desc(), VendorCase.id.desc())).all()


@router.get("/cases/{case_id}", response_model=VendorOut)
def get_case(case_id: int, db: Session = Depends(get_db)):
    return load_case(db, case_id)


@router.post("/cases/{case_id}/follow-up", response_model=CommunicationOut)
def generate_follow_up(case_id: int, db: Session = Depends(get_db)):
    case = load_case(db, case_id)
    if case.status != "PENDING":
        raise HTTPException(status_code=409, detail="This case is already finalized.")
    if not case.recommendation or case.processing_state != "COMPLETED":
        raise HTTPException(status_code=409, detail="Run the assessment before generating a follow-up.")
    # Only vendor-actionable findings are disclosed. Duplicate, fraud and document-integrity signals stay internal.
    problems = [item.message for item in case.validations
                if item.outcome in {"FAIL", "REVIEW"} and item.rule_id in VENDOR_FACING_RULES]
    if not problems:
        raise HTTPException(status_code=409, detail="Nothing to request from the vendor: open items are internal review checks.")
    bullet_list = "\n".join(f"- {message}" for message in problems)
    subject = f"Additional information required for vendor onboarding (case VF-{case.id:04d})"
    message = (
        f"Dear {case.vendor_name} team,\n\n"
        "Thank you for submitting your vendor registration. During our initial review, "
        "we identified the following items that require correction or supporting evidence:\n\n"
        f"{bullet_list}\n\n"
        "Please provide the requested information through the agreed secure submission channel. "
        "Your onboarding case remains pending until the outstanding items are resolved.\n\n"
        "Regards,\nProcurement Team"
    )
    record = Communication(vendor_case_id=case.id, channel="EMAIL", subject=subject,
                           message=message, delivery_status="DRAFT")
    db.add(record)
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="communication", status="DRAFT",
                         message=f"Drafted a vendor follow-up listing {len(problems)} item(s). No email was sent.",
                         details={"subject": subject, "items": len(problems)}))
    db.commit()
    db.refresh(record)
    return record


def _finalize(db: Session, case_id: int, payload: ReviewRequest, decision: str) -> VendorCase:
    case = load_case(db, case_id)
    if case.status != "PENDING":
        raise HTTPException(status_code=409, detail="Only pending cases can be reviewed.")
    if case.processing_state in {"QUEUED", "RUNNING"}:
        raise HTTPException(status_code=409, detail="Wait for the assessment to finish before recording a decision.")
    if not case.recommendation:
        raise HTTPException(status_code=409, detail=f"Run the assessment before {'approving' if decision == 'APPROVED' else 'rejecting'} a case.")
    if decision == "APPROVED" and case.recommendation in {"REQUEST_INFORMATION", "PROCESSING_FAILED"}:
        raise HTTPException(status_code=409, detail="Blocking requirements or processing errors remain. Resolve them before approval.")
    case.status = decision
    db.add(ReviewDecision(vendor_case_id=case.id, reviewer=payload.reviewer, decision=decision, reason=payload.reason))
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="human_review", status="COMPLETED",
                         message=f"Case {decision.lower()} by {payload.reviewer} (demo identity; authentication not yet enabled).",
                         details={"reviewer": payload.reviewer, "reason": payload.reason,
                                  "system_recommendation": case.recommendation}))
    db.commit()
    return load_case(db, case_id)


@router.post("/cases/{case_id}/approve", response_model=VendorOut)
def approve_case(case_id: int, payload: ReviewRequest, db: Session = Depends(get_db)):
    return _finalize(db, case_id, payload, "APPROVED")


@router.post("/cases/{case_id}/reject", response_model=VendorOut)
def reject_case(case_id: int, payload: ReviewRequest, db: Session = Depends(get_db)):
    return _finalize(db, case_id, payload, "REJECTED")


@router.get("/events", response_model=list[ActivityOut])
def list_events(limit: int = Query(default=200, ge=1, le=1000), db: Session = Depends(get_db)):
    rows = db.execute(select(WorkflowEvent, VendorCase.vendor_name)
                      .join(VendorCase, VendorCase.id == WorkflowEvent.vendor_case_id)
                      .order_by(WorkflowEvent.id.desc()).limit(limit)).all()
    return [ActivityOut(id=e.id, stage=e.stage, status=e.status, message=e.message, details=e.details or {},
                        created_at=e.created_at, vendor_case_id=e.vendor_case_id, vendor_name=name) for e, name in rows]


@router.get("/rules", response_model=list[RuleOut])
def list_rules():
    return [RuleOut(**rule, vendor_facing=rule["rule_id"] in VENDOR_FACING_RULES) for rule in RULES]


def _require_demo_tools() -> None:
    if not settings.enable_demo_tools:
        raise HTTPException(status_code=404, detail="Demo tools are disabled.")


@router.get("/demo/scenarios", response_model=list[ScenarioOut])
def list_scenarios():
    _require_demo_tools()
    return [ScenarioOut(key=s.key, title=s.title, vendor_name=s.form["vendor_name"], expected=s.expected,
                        summary=s.summary, tests=s.tests) for s in SCENARIOS]


@router.post("/demo/scenarios/{key}", response_model=VendorOut, status_code=status.HTTP_201_CREATED)
def launch_scenario(key: str, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    """Create a synthetic case, attach its rendered PDFs through the normal upload path and start the assessment."""
    _require_demo_tools()
    scenario = SCENARIOS_BY_KEY.get(key)
    if scenario is None:
        raise HTTPException(status_code=404, detail="Unknown demo scenario.")
    case = VendorCase(country="IN", **scenario.form)
    db.add(case)
    db.flush()
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="intake", status="COMPLETED",
                         message=f"Vendor submission received (synthetic demo scenario: {scenario.title})."))
    for document in scenario.documents:
        store_document(db, case, document.doc_type, document.filename, render_pdf(document.lines, document.scanned))
        db.flush()
    _queue_assessment(db, case, background_tasks)
    return load_case(db, case.id)


@router.post("/demo/reset", status_code=status.HTTP_204_NO_CONTENT)
def reset_demo(db: Session = Depends(get_db)):
    """Delete every case and uploaded file. Demo environments only."""
    _require_demo_tools()
    for case in db.scalars(select(VendorCase)).all():
        db.delete(case)
    db.commit()
    upload_root = Path(settings.upload_dir)
    if upload_root.exists():
        for child in upload_root.iterdir():
            if child.is_dir():
                shutil.rmtree(child, ignore_errors=True)
