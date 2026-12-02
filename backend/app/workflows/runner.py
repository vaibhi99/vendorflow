from sqlalchemy.orm import Session
from app.models.entities import VendorCase, WorkflowEvent, ValidationResult, ExtractedField
from app.services.document_text import extract_native_text, DocumentReadError
from app.services.extraction import get_extraction_provider
from app.services.ocr import extract_with_azure_document_intelligence, OCRNotConfigured
from app.services.validation import validate_case
from app.core.config import settings


def _event(db: Session, case_id: int, stage: str, status: str, message: str, details: dict | None = None):
    db.add(WorkflowEvent(vendor_case_id=case_id, stage=stage, status=status, message=message, details=details or {}))
    db.commit()  # make each stage visible to the dashboard while a run is in progress


def run_onboarding(db: Session, case: VendorCase) -> VendorCase:
    case.validations.clear()
    case.extracted_fields.clear()
    extractor = get_extraction_provider()
    provider_name = "OpenAI Responses Structured Outputs" if settings.openai_api_key else "local demo regex extractor"
    extracted_by_doc: dict[str, dict[str, str]] = {}
    unreadable: list[str] = []

    _event(db, case.id, "intake", "COMPLETED", "Vendor case loaded for processing.")
    for document in case.documents:
        _event(db, case.id, "document_extraction", "RUNNING",
               f"Processing {document.original_filename}.", {"doc_type": document.doc_type})
        try:
            text, pages = extract_native_text(document.storage_path)
            if len(text.strip()) < 20:
                try:
                    text = extract_with_azure_document_intelligence(document.storage_path)
                except OCRNotConfigured:
                    document.extraction_status = "LOW_TEXT_NEEDS_OCR"
                    unreadable.append(document.original_filename)
                    _event(db, case.id, "document_extraction", "NEEDS_REVIEW",
                           f"{document.original_filename}: no usable text; OCR provider is not configured.",
                           {"pages": pages, "characters": len(text)})
                    continue
            evidence_items = extractor.extract(text)
            extracted_by_doc[document.doc_type] = {item.field_name: item.value for item in evidence_items}
            for item in evidence_items:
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
                   f"Extracted fields from {document.original_filename} using {provider_name}.",
                   {"pages": pages, "fields_found": [item.field_name for item in evidence_items]})
        except DocumentReadError as exc:
            document.extraction_status = "FAILED"
            unreadable.append(document.original_filename)
            _event(db, case.id, "document_extraction", "FAILED", str(exc), {"filename": document.original_filename})
        except Exception as exc:
            # Provider timeouts/refusals/incomplete model responses must not become approvals.
            document.extraction_status = "PROVIDER_ERROR"
            unreadable.append(document.original_filename)
            _event(db, case.id, "document_extraction", "NEEDS_REVIEW",
                   "Extraction provider failed; manual review or retry is required.",
                   {"filename": document.original_filename, "error_type": type(exc).__name__})

    _event(db, case.id, "normalization", "COMPLETED", "Vendor names were normalized for rule-based comparison.")
    results = validate_case(db, case, extracted_by_doc)
    if unreadable:
        results.append({"rule_id": "DOC-002", "severity": "BLOCKING", "outcome": "FAIL",
                        "message": "One or more documents could not be read or contain no selectable text. OCR/manual review is required.",
                        "evidence": {"documents": unreadable}})
    for item in results:
        db.add(ValidationResult(vendor_case_id=case.id, **item))
    _event(db, case.id, "validation", "COMPLETED", f"Executed {len(results)} deterministic validation checks.",
           {"failed": sum(x["outcome"] == "FAIL" for x in results), "review": sum(x["outcome"] in {"REVIEW", "NOT_CONFIGURED"} for x in results)})

    hard_failures = [x for x in results if x["severity"] == "BLOCKING" and x["outcome"] == "FAIL"]
    reviews = [x for x in results if x["outcome"] in {"REVIEW", "NOT_CONFIGURED"}]
    if hard_failures:
        case.recommendation = "REQUEST_INFORMATION"
        case.recommendation_reason = "Blocking requirements need correction: " + "; ".join(x["message"] for x in hard_failures)
    elif reviews:
        case.recommendation = "MANUAL_REVIEW"
        case.recommendation_reason = "Some checks require human review or are not configured: " + "; ".join(x["message"] for x in reviews)
    else:
        case.recommendation = "APPROVE_RECOMMENDED"
        case.recommendation_reason = "Configured checks passed. This is a recommendation only; authorized human approval is still required."
    case.status = "PENDING"
    _event(db, case.id, "decision", "COMPLETED", case.recommendation_reason,
           {"recommendation": case.recommendation, "final_status": case.status})
    db.commit()
    db.refresh(case)
    return case
