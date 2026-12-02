from pathlib import Path
import hashlib
import uuid
from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload
from app.core.config import settings
from app.db.session import get_db, SessionLocal
from app.models.entities import VendorCase, Document, ReviewDecision, WorkflowEvent, Communication
from app.schemas.vendor import VendorCreate, VendorOut, ReviewRequest, CommunicationOut
from app.workflows.runner import run_onboarding

router = APIRouter(prefix="/api/v1", tags=["vendor onboarding"])
ALLOWED_EXTENSIONS = {".pdf", ".txt"}


def load_case(db: Session, case_id: int) -> VendorCase:
    case = db.scalar(select(VendorCase).options(
        selectinload(VendorCase.documents), selectinload(VendorCase.validations),
        selectinload(VendorCase.events), selectinload(VendorCase.reviews), selectinload(VendorCase.extracted_fields),
        selectinload(VendorCase.communications)
    ).where(VendorCase.id == case_id))
    if not case:
        raise HTTPException(status_code=404, detail="Vendor case not found")
    return case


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
    if case.status != "PENDING":
        raise HTTPException(status_code=409, detail="Documents cannot be changed after a case is finalized.")
    if case.processing_state in {"QUEUED", "RUNNING"}:
        raise HTTPException(status_code=409, detail="Wait for the current assessment to finish before changing documents.")
    allowed_doc_types = {"incorporation_certificate", "tax_certificate", "bank_proof", "address_proof"}
    if doc_type not in allowed_doc_types:
        raise HTTPException(status_code=422, detail=f"doc_type must be one of: {', '.join(sorted(allowed_doc_types))}")
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=415, detail="MVP accepts PDF and TXT files only.")
    content = await file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    if len(content) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status_code=413, detail="File exceeds configured upload limit.")
    if not content:
        raise HTTPException(status_code=400, detail="Empty file.")
    if suffix == ".pdf" and not content[:1024].lstrip().startswith(b"%PDF-"):
        raise HTTPException(status_code=415, detail="File extension is PDF but the content does not look like a PDF.")
    digest = hashlib.sha256(content).hexdigest()
    duplicate = db.scalar(select(Document).where(Document.vendor_case_id == case_id, Document.sha256 == digest))
    if duplicate:
        raise HTTPException(status_code=409, detail="This exact file has already been uploaded to this case.")
    safe_name = Path(file.filename or "document").name.replace("..", "_")
    folder = Path(settings.upload_dir) / str(case_id)
    folder.mkdir(parents=True, exist_ok=True)
    destination = folder / f"{uuid.uuid4().hex}_{safe_name}"
    destination.write_bytes(content)
    db.add(Document(vendor_case_id=case_id, doc_type=doc_type, original_filename=safe_name,
                    storage_path=str(destination), sha256=digest))
    case.recommendation = None
    case.recommendation_reason = None
    case.processing_state = "IDLE"
    db.add(WorkflowEvent(vendor_case_id=case_id, stage="document_upload", status="COMPLETED",
                         message=f"Uploaded {safe_name}.", details={"doc_type": doc_type, "sha256": digest}))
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
    if case.processing_state in {"QUEUED", "RUNNING"}:
        return case
    case.processing_state = "QUEUED"
    case.recommendation = None
    case.recommendation_reason = None
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="workflow", status="QUEUED",
                         message="Assessment queued for background execution."))
    db.commit()
    background_tasks.add_task(_run_case_background, case.id)
    return load_case(db, case.id)


@router.get("/cases", response_model=list[VendorOut])
def list_cases(db: Session = Depends(get_db)):
    ids = db.scalars(select(VendorCase.id).order_by(VendorCase.created_at.desc())).all()
    return [load_case(db, case_id) for case_id in ids]


@router.get("/cases/{case_id}", response_model=VendorOut)
def get_case(case_id: int, db: Session = Depends(get_db)):
    return load_case(db, case_id)


@router.post("/cases/{case_id}/follow-up", response_model=CommunicationOut)
def generate_follow_up(case_id: int, db: Session = Depends(get_db)):
    case = load_case(db, case_id)
    if not case.recommendation:
        raise HTTPException(status_code=409, detail="Run the assessment before generating a follow-up.")
    problems = [item.message for item in case.validations if item.outcome == "FAIL" or item.outcome == "REVIEW"]
    if not problems:
        problems = ["Please confirm whether any additional onboarding information is required."]
    bullet_list = "\n".join(f"- {message}" for message in problems)
    subject = f"Additional information required for vendor onboarding — case VF-{case.id:04d}"
    message = (
        f"Dear {case.vendor_name},\n\n"
        "Thank you for submitting your vendor registration. During our initial review, "
        "we identified the following items that require clarification or supporting evidence:\n\n"
        f"{bullet_list}\n\n"
        "Please provide the requested information through the agreed secure submission channel. "
        "Your onboarding case remains pending until the outstanding items are resolved.\n\n"
        "Regards,\nProcurement Team"
    )
    record = Communication(vendor_case_id=case.id, channel="EMAIL", subject=subject,
                           message=message, delivery_status="DRAFT")
    db.add(record)
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="communication", status="DRAFT",
                         message="Generated a vendor follow-up draft. No email was sent.",
                         details={"subject": subject}))
    db.commit()
    db.refresh(record)
    return record


@router.post("/cases/{case_id}/approve", response_model=VendorOut)
def approve_case(case_id: int, payload: ReviewRequest, db: Session = Depends(get_db)):
    case = load_case(db, case_id)
    if case.status != "PENDING":
        raise HTTPException(status_code=409, detail="Only pending cases can be reviewed.")
    if not case.recommendation:
        raise HTTPException(status_code=409, detail="Run the assessment before approving a case.")
    if case.recommendation in {"REQUEST_INFORMATION", "PROCESSING_FAILED"}:
        raise HTTPException(status_code=409, detail="Blocking requirements or processing errors remain. Resolve them before approval.")
    case.status = "APPROVED"
    db.add(ReviewDecision(vendor_case_id=case.id, reviewer=payload.reviewer,
                          decision="APPROVED", reason=payload.reason))
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="human_review", status="COMPLETED",
                         message="Case approved by an authorized reviewer (demo identity; authentication not yet enabled).",
                         details={"reviewer": payload.reviewer, "reason": payload.reason}))
    db.commit()
    return load_case(db, case_id)


@router.post("/cases/{case_id}/reject", response_model=VendorOut)
def reject_case(case_id: int, payload: ReviewRequest, db: Session = Depends(get_db)):
    case = load_case(db, case_id)
    if case.status != "PENDING":
        raise HTTPException(status_code=409, detail="Only pending cases can be reviewed.")
    if not case.recommendation:
        raise HTTPException(status_code=409, detail="Run the assessment before rejecting a case.")
    case.status = "REJECTED"
    db.add(ReviewDecision(vendor_case_id=case.id, reviewer=payload.reviewer,
                          decision="REJECTED", reason=payload.reason))
    db.add(WorkflowEvent(vendor_case_id=case.id, stage="human_review", status="COMPLETED",
                         message="Case rejected by an authorized reviewer (demo identity; authentication not yet enabled).",
                         details={"reviewer": payload.reviewer, "reason": payload.reason}))
    db.commit()
    return load_case(db, case_id)
