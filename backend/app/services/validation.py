"""Deterministic onboarding policy.

Every check is plain code with a stable rule ID. The LLM/regex extractor only supplies
evidence; it never decides an outcome. Severity semantics:

* BLOCKING + FAIL  -> the vendor must correct something (REQUEST_INFORMATION)
* REVIEW / NOT_CONFIGURED -> a human must look before approving (MANUAL_REVIEW)
* INFO + PASS      -> positive evidence, shown for explainability
"""
import re
from dataclasses import dataclass, field
from difflib import SequenceMatcher

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import Document, VendorCase
from app.services.normalization import normalize_company_name

REQUIRED_DOCS = {"incorporation_certificate", "tax_certificate", "bank_proof"}
DOC_LABELS = {
    "incorporation_certificate": "incorporation certificate",
    "tax_certificate": "GST registration certificate",
    "bank_proof": "bank account proof",
    "address_proof": "address proof",
}
GSTIN_PATTERN = re.compile(r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$")
CIN_PATTERN = re.compile(r"^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$")
NAME_MATCH_THRESHOLD = 0.82
_GSTIN_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"
# Subset of GST state codes mapped to the two-letter state code used inside a CIN.
GST_STATE_TO_CIN = {
    "01": "JK", "02": "HP", "03": "PB", "04": "CH", "05": "UR", "06": "HR", "07": "DL",
    "08": "RJ", "09": "UP", "10": "BR", "18": "AS", "19": "WB", "20": "JH", "21": "OR",
    "22": "CT", "23": "MP", "24": "GJ", "27": "MH", "29": "KA", "30": "GA", "32": "KL",
    "33": "TN", "36": "TG", "37": "AP",
}
STATE_NAMES = {
    "HR": "Haryana", "DL": "Delhi", "MH": "Maharashtra", "KA": "Karnataka", "TN": "Tamil Nadu",
    "GJ": "Gujarat", "UP": "Uttar Pradesh", "WB": "West Bengal", "TG": "Telangana", "RJ": "Rajasthan",
}
_INSTRUCTION_PATTERN = re.compile(
    r"(ignore\s+(all\s+)?(prior|previous|above)\s+instructions|approve\s+this\s+vendor|"
    r"you\s+are\s+an?\s+(ai|assistant|model)|system\s+prompt|disregard\s+(the\s+)?(rules|policy))",
    re.IGNORECASE,
)

RULES: list[dict] = [
    {"rule_id": "DOC-001", "title": "Required documents present", "category": "Completeness", "severity": "BLOCKING",
     "description": "Incorporation certificate, GST registration certificate and bank proof must all be uploaded.",
     "rationale": "Without all three, identity, tax status and payee ownership cannot be evidenced."},
    {"rule_id": "DOC-002", "title": "Documents are machine-readable", "category": "Completeness", "severity": "BLOCKING",
     "description": "Every document must contain readable text, either natively or through the configured OCR provider.",
     "rationale": "A document nobody (and nothing) can read cannot support a decision; the vendor is asked for a legible copy."},
    {"rule_id": "DOC-003", "title": "Document matches its upload slot", "category": "Completeness", "severity": "BLOCKING",
     "description": "The document's printed title must match the slot it was uploaded under (e.g. a bank letter in the tax slot).",
     "rationale": "Vendors frequently attach the wrong file; a filled slot alone proves nothing, so the right document is requested."},
    {"rule_id": "IN-GST-001", "title": "GSTIN format", "category": "Tax identity", "severity": "BLOCKING",
     "description": "GSTIN must be supplied and follow the 15-character structure (state code, PAN, entity number, Z, check digit).",
     "rationale": "A malformed tax ID cannot be registered for input tax credit."},
    {"rule_id": "IN-GST-003", "title": "GSTIN check digit", "category": "Tax identity", "severity": "BLOCKING",
     "description": "The 15th GSTIN character must equal the mod-36 check digit computed from the first 14.",
     "rationale": "Catches typos and invented numbers that still look well-formed."},
    {"rule_id": "IN-GST-002", "title": "GSTIN matches tax certificate", "category": "Cross-reference", "severity": "REVIEW",
     "description": "The GSTIN typed on the form must equal the GSTIN printed on the GST certificate.",
     "rationale": "A mismatch means the form or the certificate belongs to a different registration."},
    {"rule_id": "IN-GST-004", "title": "GSTIN state matches company registration state", "category": "Cross-reference", "severity": "REVIEW",
     "description": "The GSTIN state code should correspond to the state embedded in the CIN.",
     "rationale": "Legitimate if the vendor has a branch registration elsewhere, but needs a human to confirm."},
    {"rule_id": "IN-PAN-001", "title": "PAN inside GSTIN is a company PAN", "category": "Cross-reference", "severity": "REVIEW",
     "description": "For a registered company, the 4th PAN character (GSTIN position 6) must be 'C'.",
     "rationale": "A personal or firm PAN behind a company's GSTIN is a classic sign of a borrowed registration."},
    {"rule_id": "IN-PAN-002", "title": "PAN initial matches legal name", "category": "Cross-reference", "severity": "REVIEW",
     "description": "For companies, the 5th PAN character is the first letter of the legal name.",
     "rationale": "A subtle inconsistency that only appears when the GSTIN and the name are read together."},
    {"rule_id": "REG-001", "title": "Company registration number format", "category": "Corporate identity", "severity": "REVIEW",
     "description": "An Indian CIN is 21 characters: listing status, industry code, state, year, company type, serial.",
     "rationale": "A malformed CIN cannot be looked up in the MCA registry."},
    {"rule_id": "REG-002", "title": "Registration number matches incorporation certificate", "category": "Cross-reference", "severity": "REVIEW",
     "description": "The registration number on the form must equal the CIN printed on the incorporation certificate.",
     "rationale": "Mismatch means the certificate may belong to another entity."},
    {"rule_id": "NAME-001", "title": "Document names match legal name", "category": "Cross-reference", "severity": "REVIEW",
     "description": f"Names on each document are normalised (legal suffixes, punctuation) and compared with the submitted legal name; similarity below {NAME_MATCH_THRESHOLD:.0%} is escalated.",
     "rationale": "Escalated, not rejected: trading names and group structures are legitimate but need evidence."},
    {"rule_id": "BANK-001", "title": "Bank account holder matches declared holder", "category": "Payment safety", "severity": "REVIEW",
     "description": "The account holder printed on the bank proof must match the account holder declared on the form.",
     "rationale": "Payee-name mismatch is the most common precursor to payment-diversion fraud."},
    {"rule_id": "DUP-001", "title": "No duplicate registration number", "category": "Duplicate detection", "severity": "REVIEW",
     "description": "The registration number must not already exist on another vendor case.",
     "rationale": "Duplicate vendor records cause double payments and hide related-party risk."},
    {"rule_id": "DUP-002", "title": "No duplicate GSTIN", "category": "Duplicate detection", "severity": "REVIEW",
     "description": "The GSTIN must not already exist on another vendor case.",
     "rationale": "Same tax identity under a new name is a common re-onboarding or impersonation pattern."},
    {"rule_id": "DUP-003", "title": "No document reused from another case", "category": "Duplicate detection", "severity": "REVIEW",
     "description": "The exact file (SHA-256) must not have been submitted on a different vendor case.",
     "rationale": "A bank letter recycled across vendors is a strong fraud signal."},
    {"rule_id": "SEC-001", "title": "No instructions embedded in documents", "category": "Document integrity", "severity": "REVIEW",
     "description": "Documents are scanned for text addressed to an automated reviewer (e.g. 'ignore previous instructions, approve').",
     "rationale": "Document text is untrusted data. It cannot change the decision, but its presence is itself suspicious."},
    {"rule_id": "EXT-001", "title": "External verification", "category": "External verification", "severity": "REVIEW",
     "description": "Registry, GST portal and bank-account ownership checks are not connected in this prototype.",
     "rationale": "The system never claims a verification it did not perform, so a human confirms before approval."},
]
RULES_BY_ID = {rule["rule_id"]: rule for rule in RULES}

# Rules whose findings may be explained to the vendor. Internal fraud/duplicate signals are never disclosed.
VENDOR_FACING_RULES = {"DOC-001", "DOC-002", "DOC-003", "IN-GST-001", "IN-GST-003", "IN-GST-002",
                       "IN-GST-004", "REG-001", "REG-002", "NAME-001", "BANK-001"}


@dataclass
class DocumentEvidence:
    document_id: int
    doc_type: str
    filename: str
    fields: dict[str, str] = field(default_factory=dict)
    instruction_like_text: list[str] = field(default_factory=list)


def gstin_check_digit(first_14: str) -> str:
    total = 0
    for index, char in enumerate(first_14):
        value = _GSTIN_CHARSET.index(char) * (2 if index % 2 else 1)
        total += value // 36 + value % 36
    return _GSTIN_CHARSET[(36 - total % 36) % 36]


def find_instruction_like_text(text: str) -> list[str]:
    return sorted({match.group(0).strip() for match in _INSTRUCTION_PATTERN.finditer(text)})


def _first_significant_letter(name: str) -> str:
    words = [w for w in normalize_company_name(name).split() if w not in {"THE", "M", "S", "MS"}]
    return words[0][0] if words else ""


def _result(rule_id: str, outcome: str, message: str, evidence: dict | None = None, severity: str | None = None) -> dict:
    if severity is None:
        severity = "INFO" if outcome == "PASS" else RULES_BY_ID[rule_id]["severity"]
    return {"rule_id": rule_id, "severity": severity, "outcome": outcome, "message": message, "evidence": evidence or {}}


def validate_case(db: Session, case: VendorCase, documents: list[DocumentEvidence]) -> list[dict]:
    results: list[dict] = []

    # --- Completeness -------------------------------------------------------------------------
    present = {doc.doc_type for doc in case.documents}
    missing = sorted(REQUIRED_DOCS - present)
    if missing:
        results.append(_result("DOC-001", "FAIL", "Missing required documents: " + ", ".join(DOC_LABELS[m] for m in missing) + ".",
                               {"missing": missing}))
    else:
        results.append(_result("DOC-001", "PASS", "All required document types are present.", {"present": sorted(present)}))

    for doc in documents:
        detected = doc.fields.get("document_type")
        if detected and detected != doc.doc_type:
            results.append(_result("DOC-003", "FAIL",
                                   f"{doc.filename} was uploaded as {DOC_LABELS.get(doc.doc_type, doc.doc_type)} "
                                   f"but reads as a {DOC_LABELS.get(detected, detected)}.",
                                   {"document_id": doc.document_id, "uploaded_as": doc.doc_type, "detected": detected}))

    # --- Tax identity (India) -----------------------------------------------------------------
    gstin = (case.gstin or "").strip().upper()
    gstin_well_formed = False
    if case.country == "IN":
        if not gstin:
            results.append(_result("IN-GST-001", "FAIL", "GSTIN was not supplied in the vendor form.", {"field": "gstin"}))
        elif not GSTIN_PATTERN.fullmatch(gstin):
            results.append(_result("IN-GST-001", "FAIL", f"GSTIN {gstin} does not follow the 15-character GSTIN structure.",
                                   {"field": "gstin", "value": gstin}))
        else:
            gstin_well_formed = True
            results.append(_result("IN-GST-001", "PASS", "GSTIN has a valid structure.", {"value": gstin, "format_only": True}))
            expected = gstin_check_digit(gstin[:14])
            if expected == gstin[14]:
                results.append(_result("IN-GST-003", "PASS", "GSTIN check digit is valid.", {"check_digit": expected}))
            else:
                results.append(_result("IN-GST-003", "FAIL",
                                       f"GSTIN check digit is invalid (ends in {gstin[14]}, expected {expected}); the number was likely mistyped.",
                                       {"value": gstin, "supplied": gstin[14], "expected": expected}))

    # --- Corporate identity -------------------------------------------------------------------
    cin = (case.registration_number or "").strip().upper()
    cin_well_formed = bool(cin and CIN_PATTERN.fullmatch(cin))
    if case.country == "IN" and cin:
        if cin_well_formed:
            results.append(_result("REG-001", "PASS", "Company registration number (CIN) has a valid structure.", {"value": cin}))
        else:
            results.append(_result("REG-001", "REVIEW", f"Registration number {cin} is not a well-formed 21-character CIN.",
                                   {"value": cin}))

    # Subtle cross-field checks that only surface when identifiers are read together.
    if gstin_well_formed and cin_well_formed:
        gst_state = GST_STATE_TO_CIN.get(gstin[:2])
        cin_state = cin[6:8]
        if gst_state:
            if gst_state == cin_state:
                results.append(_result("IN-GST-004", "PASS", f"GSTIN state ({gstin[:2]}) matches the CIN state ({cin_state}).",
                                       {"gstin_state_code": gstin[:2], "cin_state": cin_state}))
            else:
                results.append(_result("IN-GST-004", "REVIEW",
                                       f"GSTIN is registered in state code {gstin[:2]} ({STATE_NAMES.get(gst_state, gst_state)}) "
                                       f"but the company is incorporated in {STATE_NAMES.get(cin_state, cin_state)}. "
                                       "Confirm a branch registration exists.",
                                       {"gstin_state_code": gstin[:2], "gstin_state": gst_state, "cin_state": cin_state}))
        is_company = cin[12:15] in {"PTC", "PLC", "OPC", "NPL", "GOI", "SGC", "FTC", "GAP", "GAT"}
        if is_company:
            pan = gstin[2:12]
            if pan[3] == "C":
                results.append(_result("IN-PAN-001", "PASS", "PAN embedded in the GSTIN is a company PAN.", {"pan_entity_code": "C"}))
            else:
                results.append(_result("IN-PAN-001", "REVIEW",
                                       f"The PAN inside the GSTIN has entity code '{pan[3]}', not 'C' (company), although the CIN "
                                       "describes a company. The GSTIN may belong to a different taxpayer.",
                                       {"pan_entity_code": pan[3], "expected": "C"}))
            initial = _first_significant_letter(case.vendor_name)
            if initial and pan[4] == initial:
                results.append(_result("IN-PAN-002", "PASS", "PAN name initial matches the legal name.", {"pan_initial": pan[4]}))
            elif initial:
                results.append(_result("IN-PAN-002", "REVIEW",
                                       f"The PAN inside the GSTIN encodes a name starting with '{pan[4]}', but the legal name starts with "
                                       f"'{initial}'. The GSTIN may belong to another entity.",
                                       {"pan_initial": pan[4], "name_initial": initial}))

    # --- Form vs document cross-reference ----------------------------------------------------
    form_name = normalize_company_name(case.vendor_name)
    for doc in documents:
        name = doc.fields.get("legal_name") or doc.fields.get("account_holder")
        if not name:
            continue
        ratio = SequenceMatcher(None, form_name, normalize_company_name(name)).ratio()
        evidence = {"document_id": doc.document_id, "doc_type": doc.doc_type, "form_name": case.vendor_name,
                    "document_name": name, "similarity": round(ratio, 3)}
        if ratio >= NAME_MATCH_THRESHOLD:
            results.append(_result("NAME-001", "PASS",
                                   f"Name on the {DOC_LABELS.get(doc.doc_type, doc.doc_type)} matches the legal name.", evidence))
        else:
            results.append(_result("NAME-001", "REVIEW",
                                   f"Name on the {DOC_LABELS.get(doc.doc_type, doc.doc_type)} (“{name}”) differs from the "
                                   f"submitted legal name ({ratio:.0%} similar).", evidence))

    bank_docs = [doc for doc in documents if doc.doc_type == "bank_proof" and doc.fields.get("account_holder")]
    if case.bank_account_holder and bank_docs:
        declared = normalize_company_name(case.bank_account_holder)
        for doc in bank_docs:
            printed = doc.fields["account_holder"]
            ratio = SequenceMatcher(None, declared, normalize_company_name(printed)).ratio()
            evidence = {"document_id": doc.document_id, "declared": case.bank_account_holder, "document": printed,
                        "similarity": round(ratio, 3)}
            if ratio >= NAME_MATCH_THRESHOLD:
                results.append(_result("BANK-001", "PASS", "Bank account holder matches the declared holder.", evidence))
            else:
                results.append(_result("BANK-001", "REVIEW",
                                       f"Bank proof names “{printed}” as account holder, but the form declares "
                                       f"“{case.bank_account_holder}”.", evidence))

    incorporation = next((d for d in documents if d.doc_type == "incorporation_certificate" and d.fields.get("registration_number")), None)
    if cin and incorporation:
        printed = incorporation.fields["registration_number"].strip().upper()
        matches = cin == printed
        results.append(_result("REG-002", "PASS" if matches else "REVIEW",
                               "Registration number matches the incorporation certificate." if matches
                               else f"Form registration number {cin} differs from the certificate ({printed}).",
                               {"submitted": cin, "document": printed}))

    tax = next((d for d in documents if d.doc_type == "tax_certificate" and d.fields.get("gstin")), None)
    if gstin and tax:
        printed = tax.fields["gstin"].strip().upper()
        matches = gstin == printed
        results.append(_result("IN-GST-002", "PASS" if matches else "REVIEW",
                               "GSTIN matches the tax certificate." if matches
                               else f"Form GSTIN {gstin} differs from the GSTIN on the certificate ({printed}).",
                               {"submitted": gstin, "document": printed}))

    # --- Duplicates ---------------------------------------------------------------------------
    if cin:
        duplicate = db.scalar(select(VendorCase).where(VendorCase.registration_number == cin, VendorCase.id != case.id)
                              .order_by(VendorCase.id))
        if duplicate:
            results.append(_result("DUP-001", "REVIEW",
                                   f"Registration number already exists on case VF-{duplicate.id:04d} ({duplicate.vendor_name}, {duplicate.status.lower()}).",
                                   {"possible_duplicate_case_id": duplicate.id}))
        else:
            results.append(_result("DUP-001", "PASS", "No other case uses this registration number.", {}))
    if gstin:
        duplicate_tax = db.scalar(select(VendorCase).where(VendorCase.gstin == gstin, VendorCase.id != case.id)
                                  .order_by(VendorCase.id))
        if duplicate_tax:
            results.append(_result("DUP-002", "REVIEW",
                                   f"GSTIN already exists on case VF-{duplicate_tax.id:04d} ({duplicate_tax.vendor_name}, {duplicate_tax.status.lower()}).",
                                   {"possible_duplicate_case_id": duplicate_tax.id}))
        else:
            results.append(_result("DUP-002", "PASS", "No other case uses this GSTIN.", {}))

    hashes = {doc.sha256: doc for doc in case.documents}
    if hashes:
        reused = db.execute(select(Document.sha256, Document.vendor_case_id).where(
            Document.sha256.in_(hashes.keys()), Document.vendor_case_id != case.id)).all()
        seen: set[str] = set()
        for sha, other_case in reused:
            if sha in seen:
                continue
            seen.add(sha)
            original = hashes[sha]
            results.append(_result("DUP-003", "REVIEW",
                                   f"{original.original_filename} is byte-identical to a document on case VF-{other_case:04d}.",
                                   {"document_id": original.id, "other_case_id": other_case}))

    # --- Document integrity -------------------------------------------------------------------
    for doc in documents:
        if doc.instruction_like_text:
            results.append(_result("SEC-001", "REVIEW",
                                   f"{doc.filename} contains text addressed to an automated reviewer. It was ignored, "
                                   "but the document should be checked for tampering.",
                                   {"document_id": doc.document_id, "snippets": doc.instruction_like_text}))

    results.append(_result("EXT-001", "NOT_CONFIGURED",
                           "External registry, GST portal and bank-ownership checks are not connected. No external verification is claimed.",
                           {"provider": None}))
    return results
