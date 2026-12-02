from app.services.validation import GSTIN_PATTERN, REQUIRED_DOCS


def test_indian_gstin_format_fixture():
    assert GSTIN_PATTERN.fullmatch("06ABCDE1234F1Z5")
    assert not GSTIN_PATTERN.fullmatch("NOT-A-GSTIN")


def test_required_document_policy_is_explicit():
    assert REQUIRED_DOCS == {"incorporation_certificate", "tax_certificate", "bank_proof"}
