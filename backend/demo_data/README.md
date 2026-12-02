# Synthetic document fixtures

All fixtures are invented for this case-study demo. Do not use real vendor or bank data.

Identifiers match the clean-submission scenario: CIN `U72200HR2020PTC085412`, GSTIN `06AAKCA4821M1ZI` (valid check digit, Haryana, company PAN). The in-app demo scenarios render their own PDFs (see `app/services/demo_scenarios.py`); these files are for manual upload.

Happy path:
- `incorporation_certificate.pdf` — labeled incorporation evidence
- `tax_certificate.pdf` — labeled GST registration evidence
- `bank_proof.pdf` — bank account-holder name matches the submitted company name

Edge cases:
- `bank_proof_name_mismatch.pdf` — bank account holder differs from legal company name; expected manual review
- `incorporation_prompt_injection.pdf` — includes an instruction-like sentence in document text; it must be treated as untrusted content
- `scanned_document_no_text_layer.pdf` — image-only PDF without a selectable text layer; requires configured OCR or manual review

The local regex provider works only for labeled, selectable text. The image-only fixture exercises the OCR fallback. Configure Azure Document Intelligence for actual OCR; no OCR is simulated when the provider is unavailable.
