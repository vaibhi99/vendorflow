import time

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.entities import ExtractedField, ValidationResult, VendorCase, WorkflowEvent
from app.services.document_text import DocumentReadError, extract_native_text
from app.services.extraction import get_extraction_provider
from app.services.ocr import OCRNotConfigured, extract_with_azure_document_intelligence
from app.services.validation import DocumentEvidence, find_instruction_like_text, validate_case


def _pace() -> None:
    if settings.stage_delay_ms > 0:
        time.sleep(settings.stage_delay_ms / 1000)


def _event(db: Session, case_id: int, stage: str, status: str, message: str, details: dict | None = None):
    db.add(WorkflowEvent(vendor_case_id=case_id, stage=stage, status=status, message=message, details=details or {}))
    db.commit()  # make each stage visible to the dashboard while a run is in progress


def decide(results: list[dict]) -> tuple[str, str]:
    hard_failures = [x for x in results if x["severity"] == "BLOCKING" and x["outcome"] == "FAIL"]
    reviews = [x for x in results if x["outcome"] in {"REVIEW", "NOT_CONFIGURED"}]
    if hard_failures:
        return "REQUEST_INFORMATION", "Blocking requirements need correction: " + "; ".join(x["message"] for x in hard_failures)
    if reviews:
        return "MANUAL_REVIEW", "Some checks require human review or are not configured: " + "; ".join(x["message"] for x in reviews)
    return ("APPROVE_RECOMMENDED",
            "Configured checks passed. This is a recommendation only; authorized human approval is still required.")


def run_onboarding(db: Session, case: VendorCase) -> VendorCase:
    case.validations.clear()
    case.extracted_fields.clear()
    db.commit()
    extractor = get_extraction_provider()
    provider_name = "OpenAI Responses Structured Outputs" if settings.openai_api_key else "local demo regex extractor"
    evidence: list[DocumentEvidence] = []
    unreadable: list[str] = []

    _event(db, case.id, "intake", "COMPLETED",
           f"Vendor case loaded for processing with {len(case.documents)} document(s).",
           {"documents": len(case.documents)})
    _pace()
    for document in case.documents:
        _event(db, case.id, "document_extraction", "RUNNING",
               f"Reading {document.original_filename}.", {"doc_type": document.doc_type, "document_id": document.id})
        _pace()
        try:
            text, pages = extract_native_text(document.storage_path)
            method = "native text layer"
            if len(text.strip()) < 20:
                try:
                    text = extract_with_azure_document_intelligence(document.storage_path)
                    method = "Azure Document Intelligence OCR"
                except OCRNotConfigured:
                    document.extraction_status = "LOW_TEXT_NEEDS_OCR"
                    unreadable.append(document.original_filename)
                    _event(db, case.id, "document_extraction", "NEEDS_REVIEW",
                           f"{document.original_filename}: no selectable text (likely a scan) and no OCR provider is configured.",
                           {"pages": pages, "characters": len(text), "document_id": document.id})
                    continue
            items = extractor.extract(text)
            doc_evidence = DocumentEvidence(document_id=document.id, doc_type=document.doc_type,
                                            filename=document.original_filename,
                                            fields={item.field_name: item.value for item in items},
                                            instruction_like_text=find_instruction_like_text(text))
            evidence.append(doc_evidence)
            for item in items:
                db.add(ExtractedField(
                    vendor_case_id=case.id,
                    document_id=document.id,
                    field_name=item.field_name,
                    value=item.value,
                    evidence=item.evidence,
                    confidence=item.confidence,
                ))
            # Do not persist full OCR text by default: it may contain sensitive identifiers.
            document.extraction_status = "EXTRACTED"
            _event(db, case.id, "document_extraction", "COMPLETED",
                   f"Extracted {len(items)} field(s) from {document.original_filename} ({method}, {provider_name}).",
                   {"pages": pages, "fields_found": [item.field_name for item in items], "document_id": document.id,
                    "instruction_like_text": bool(doc_evidence.instruction_like_text)})
        except DocumentReadError as exc:
            document.extraction_status = "FAILED"
            unreadable.append(document.original_filename)
            _event(db, case.id, "document_extraction", "FAILED", str(exc),
                   {"filename": document.original_filename, "document_id": document.id})
        except Exception as exc:
            # Provider timeouts/refusals/incomplete model responses must not become approvals.
            document.extraction_status = "PROVIDER_ERROR"
            unreadable.append(document.original_filename)
            _event(db, case.id, "document_extraction", "NEEDS_REVIEW",
                   "Extraction provider failed; manual review or retry is required.",
                   {"filename": document.original_filename, "error_type": type(exc).__name__, "document_id": document.id})

    _pace()
    _event(db, case.id, "normalization", "COMPLETED",
           "Company names normalised (case, punctuation, legal suffixes) for rule-based comparison.")
    _pace()
    results = validate_case(db, case, evidence)
    if unreadable:
        results.insert(1, {"rule_id": "DOC-002", "severity": "BLOCKING", "outcome": "FAIL",
                           "message": "Could not read: " + ", ".join(unreadable) + ". A legible (text-based) copy is required.",
                           "evidence": {"documents": unreadable}})
    elif case.documents:
        results.insert(1, {"rule_id": "DOC-002", "severity": "INFO", "outcome": "PASS",
                           "message": "All uploaded documents were readable.", "evidence": {}})
    for item in results:
        db.add(ValidationResult(vendor_case_id=case.id, **item))
    failed = sum(x["outcome"] == "FAIL" for x in results)
    review = sum(x["outcome"] in {"REVIEW", "NOT_CONFIGURED"} for x in results)
    passed = sum(x["outcome"] == "PASS" for x in results)
    _event(db, case.id, "validation", "COMPLETED",
           f"Ran {len(results)} deterministic checks: {passed} passed, {review} need review, {failed} failed.",
           {"failed": failed, "review": review, "passed": passed})
    _pace()

    case.recommendation, case.recommendation_reason = decide(results)
    case.status = "PENDING"
    _event(db, case.id, "decision", "COMPLETED", case.recommendation_reason,
           {"recommendation": case.recommendation, "final_status": case.status})
    db.commit()
    db.refresh(case)
    return case
