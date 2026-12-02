import re
from difflib import SequenceMatcher
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models.entities import VendorCase
from app.services.normalization import normalize_company_name

REQUIRED_DOCS = {"incorporation_certificate", "tax_certificate", "bank_proof"}
GSTIN_PATTERN = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")


def validate_case(db: Session, case: VendorCase, extracted_by_doc: dict[str, dict[str, str]]) -> list[dict]:
    results: list[dict] = []
    present = {doc.doc_type for doc in case.documents}
    missing = sorted(REQUIRED_DOCS - present)
    if missing:
        results.append({"rule_id": "DOC-001", "severity": "BLOCKING", "outcome": "FAIL",
                        "message": f"Missing required documents: {', '.join(missing)}", "evidence": {"missing": missing}})
    else:
        results.append({"rule_id": "DOC-001", "severity": "INFO", "outcome": "PASS",
                        "message": "All required document types are present.", "evidence": {"present": sorted(present)}})

    if case.country == "IN":
        if case.gstin:
            valid = bool(GSTIN_PATTERN.fullmatch(case.gstin.strip().upper()))
            results.append({"rule_id": "IN-GST-001", "severity": "BLOCKING" if not valid else "INFO",
                            "outcome": "PASS" if valid else "FAIL",
                            "message": "GSTIN has a valid format." if valid else "GSTIN format is invalid.",
                            "evidence": {"field": "gstin", "format_only": True}})
        else:
            results.append({"rule_id": "IN-GST-001", "severity": "BLOCKING", "outcome": "FAIL",
                            "message": "GSTIN was not supplied in the vendor form.", "evidence": {"field": "gstin"}})

    form_name = normalize_company_name(case.vendor_name)
    doc_names = []
    for doc_type, fields in extracted_by_doc.items():
        name = fields.get("legal_name") or fields.get("account_holder")
        if name:
            doc_names.append((doc_type, normalize_company_name(name), name))
    for doc_type, normalized, original in doc_names:
        ratio = SequenceMatcher(None, form_name, normalized).ratio()
        if ratio < 0.82:
            results.append({"rule_id": "NAME-001", "severity": "REVIEW", "outcome": "REVIEW",
                            "message": f"Name in {doc_type} differs from the submitted vendor name.",
                            "evidence": {"form_name": case.vendor_name, "document_name": original, "similarity": round(ratio, 3)}})

    submitted_registration = (case.registration_number or "").strip().upper()
    extracted_registration = extracted_by_doc.get("incorporation_certificate", {}).get("registration_number", "").strip().upper()
    if submitted_registration and extracted_registration:
        matches = submitted_registration == extracted_registration
        results.append({"rule_id": "REG-002", "severity": "INFO" if matches else "REVIEW",
                        "outcome": "PASS" if matches else "REVIEW",
                        "message": "Registration number matches the incorporation document." if matches else "Registration number differs from the incorporation document.",
                        "evidence": {"submitted": submitted_registration, "document": extracted_registration}})

    submitted_gstin = (case.gstin or "").strip().upper()
    extracted_gstin = extracted_by_doc.get("tax_certificate", {}).get("gstin", "").strip().upper()
    if submitted_gstin and extracted_gstin:
        matches = submitted_gstin == extracted_gstin
        results.append({"rule_id": "IN-GST-002", "severity": "INFO" if matches else "REVIEW",
                        "outcome": "PASS" if matches else "REVIEW",
                        "message": "GSTIN matches the tax certificate." if matches else "Submitted GSTIN differs from the tax certificate.",
                        "evidence": {"submitted": submitted_gstin, "document": extracted_gstin}})

    if case.registration_number:
        duplicate = db.scalar(select(VendorCase).where(
            VendorCase.registration_number == case.registration_number,
            VendorCase.id != case.id
        ))
        if duplicate:
            results.append({"rule_id": "DUP-001", "severity": "REVIEW", "outcome": "REVIEW",
                            "message": "Registration number already exists on another case; manual review required.",
                            "evidence": {"possible_duplicate_case_id": duplicate.id}})
        else:
            results.append({"rule_id": "DUP-001", "severity": "INFO", "outcome": "PASS",
                            "message": "No exact registration-number duplicate found in this demo database.", "evidence": {}})

    if case.gstin:
        duplicate_tax = db.scalar(select(VendorCase).where(
            VendorCase.gstin == case.gstin,
            VendorCase.id != case.id
        ))
        if duplicate_tax:
            results.append({"rule_id": "DUP-002", "severity": "REVIEW", "outcome": "REVIEW",
                            "message": "GSTIN already exists on another case; manual review is required.",
                            "evidence": {"possible_duplicate_case_id": duplicate_tax.id}})

    results.append({"rule_id": "EXT-001", "severity": "REVIEW", "outcome": "NOT_CONFIGURED",
                    "message": "External registry, tax authority and bank ownership checks are not connected. No external verification is claimed.",
                    "evidence": {"provider": None}})
    return results
