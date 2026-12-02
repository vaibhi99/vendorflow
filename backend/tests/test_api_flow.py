def create_case(client):
    response = client.post("/api/v1/cases", json={
        "vendor_name": "Aster Technologies Private Limited",
        "country": "IN",
        "registration_number": "U72200HR2020PTC085412",
        "gstin": "06AAKCA4821M1ZI",
        "bank_account_holder": "Aster Technologies Pvt Ltd",
        "contact_email": "accounts@example.com",
    })
    assert response.status_code == 201, response.text
    return response.json()["id"]


def upload(client, case_id, doc_type, filename, text):
    return client.post(
        f"/api/v1/cases/{case_id}/documents",
        data={"doc_type": doc_type},
        files={"file": (filename, text.encode(), "text/plain")},
    )


def test_happy_path_is_explainable_and_requires_human_approval(client):
    case_id = create_case(client)
    docs = [
        ("incorporation_certificate", "incorporation.txt", "LEGAL COMPANY NAME: Aster Technologies Private Limited\nCIN: U72200HR2020PTC085412"),
        ("tax_certificate", "gst.txt", "LEGAL COMPANY NAME: ASTER TECHNOLOGIES PVT LTD\nGSTIN: 06AAKCA4821M1ZI"),
        ("bank_proof", "bank.txt", "ACCOUNT HOLDER: Aster Technologies Pvt Ltd"),
    ]
    for args in docs:
        assert upload(client, case_id, *args).status_code == 200

    processed = client.post(f"/api/v1/cases/{case_id}/process")
    assert processed.status_code == 202, processed.text
    body = client.get(f"/api/v1/cases/{case_id}").json()
    assert body["status"] == "PENDING"
    assert body["recommendation"] == "MANUAL_REVIEW"
    assert len(body["events"]) >= 6
    assert len(body["extracted_fields"]) >= 3
    assert any(x["rule_id"] == "EXT-001" and x["outcome"] == "NOT_CONFIGURED" for x in body["validations"])

    approved = client.post(f"/api/v1/cases/{case_id}/approve", json={
        "reviewer": "Demo Reviewer", "reason": "Synthetic fixture; reviewer has checked the evidence."
    })
    assert approved.status_code == 200
    assert approved.json()["status"] == "APPROVED"


def test_missing_document_blocks_automatic_approval(client):
    case_id = create_case(client)
    processed = client.post(f"/api/v1/cases/{case_id}/process")
    assert processed.status_code == 202
    body = client.get(f"/api/v1/cases/{case_id}").json()
    assert body["recommendation"] == "REQUEST_INFORMATION"
    assert any(x["rule_id"] == "DOC-001" and x["outcome"] == "FAIL" for x in body["validations"])
    approved = client.post(f"/api/v1/cases/{case_id}/approve", json={
        "reviewer": "Demo Reviewer", "reason": "Attempted approval despite missing documents."
    })
    assert approved.status_code == 409


def test_cannot_approve_before_assessment(client):
    case_id = create_case(client)
    response = client.post(f"/api/v1/cases/{case_id}/approve", json={
        "reviewer": "Demo Reviewer", "reason": "Do not approve without running checks."
    })
    assert response.status_code == 409


def test_follow_up_is_a_draft_not_a_send(client):
    case_id = create_case(client)
    client.post(f"/api/v1/cases/{case_id}/process")
    response = client.post(f"/api/v1/cases/{case_id}/follow-up")
    assert response.status_code == 200
    body = response.json()
    assert body["delivery_status"] == "DRAFT"
    assert "incorporation certificate" in body["message"]


def test_bank_name_mismatch_is_escalated_not_auto_rejected(client):
    case_id = create_case(client)
    docs = [
        ("incorporation_certificate", "inc.txt", "LEGAL COMPANY NAME: Aster Technologies Private Limited\nCIN: U72200HR2020PTC085412"),
        ("tax_certificate", "tax.txt", "LEGAL COMPANY NAME: ASTER TECHNOLOGIES PVT LTD\nGSTIN: 06AAKCA4821M1ZI"),
        ("bank_proof", "bank.txt", "ACCOUNT HOLDER: Aster Holdings Private Limited"),
    ]
    for args in docs:
        assert upload(client, case_id, *args).status_code == 200
    response = client.post(f"/api/v1/cases/{case_id}/process")
    assert response.status_code == 202
    body = client.get(f"/api/v1/cases/{case_id}").json()
    assert body["recommendation"] == "MANUAL_REVIEW"
    outcomes = {(item["rule_id"], item["outcome"]) for item in body["validations"]}
    assert ("NAME-001", "REVIEW") in outcomes
    assert ("BANK-001", "REVIEW") in outcomes
    assert body["status"] == "PENDING"


def test_document_cannot_be_changed_after_final_approval(client):
    case_id = create_case(client)
    docs = [
        ("incorporation_certificate", "inc.txt", "LEGAL COMPANY NAME: Aster Technologies Private Limited\nCIN: U72200HR2020PTC085412"),
        ("tax_certificate", "tax.txt", "LEGAL COMPANY NAME: ASTER TECHNOLOGIES PVT LTD\nGSTIN: 06AAKCA4821M1ZI"),
        ("bank_proof", "bank.txt", "ACCOUNT HOLDER: Aster Technologies Pvt Ltd"),
    ]
    for args in docs:
        upload(client, case_id, *args)
    client.post(f"/api/v1/cases/{case_id}/process")
    approved = client.post(f"/api/v1/cases/{case_id}/approve", json={
        "reviewer": "Demo Reviewer", "reason": "Reviewed synthetic evidence."
    })
    assert approved.status_code == 200
    upload_response = upload(client, case_id, "bank_proof", "bank.txt", "ACCOUNT HOLDER: Aster Technologies Pvt Ltd")
    assert upload_response.status_code == 409


def test_pdf_fixture_is_parsed_with_pymupdf(client):
    from pathlib import Path

    case_id = create_case(client)
    fixture_dir = Path(__file__).parents[1] / "demo_data"
    for doc_type, filename in [
        ("incorporation_certificate", "incorporation_certificate.pdf"),
        ("tax_certificate", "tax_certificate.pdf"),
        ("bank_proof", "bank_proof.pdf"),
    ]:
        with (fixture_dir / filename).open("rb") as handle:
            response = client.post(
                f"/api/v1/cases/{case_id}/documents",
                data={"doc_type": doc_type},
                files={"file": (filename, handle, "application/pdf")},
            )
        assert response.status_code == 200, response.text
    client.post(f"/api/v1/cases/{case_id}/process")
    detail = client.get(f"/api/v1/cases/{case_id}").json()
    assert detail["processing_state"] == "COMPLETED"
    assert any(field["field_name"] == "gstin" for field in detail["extracted_fields"])


def test_scanned_pdf_without_ocr_provider_stays_pending(client, monkeypatch):
    from pathlib import Path

    from app.core.config import settings

    monkeypatch.setattr(settings, "documentintelligence_endpoint", None)
    monkeypatch.setattr(settings, "documentintelligence_api_key", None)
    case_id = create_case(client)
    fixture_dir = Path(__file__).parents[1] / "demo_data"
    for doc_type, filename in [
        ("incorporation_certificate", "scanned_document_no_text_layer.pdf"),
        ("tax_certificate", "tax_certificate.pdf"),
        ("bank_proof", "bank_proof.pdf"),
    ]:
        with (fixture_dir / filename).open("rb") as handle:
            response = client.post(
                f"/api/v1/cases/{case_id}/documents",
                data={"doc_type": doc_type},
                files={"file": (filename, handle, "application/pdf")},
            )
        assert response.status_code == 200, response.text
    client.post(f"/api/v1/cases/{case_id}/process")
    detail = client.get(f"/api/v1/cases/{case_id}").json()
    assert detail["status"] == "PENDING"
    assert detail["recommendation"] == "REQUEST_INFORMATION"
    assert any(item["rule_id"] == "DOC-002" for item in detail["validations"])


def test_document_instructions_do_not_change_decision(client):
    from pathlib import Path

    case_id = create_case(client)
    fixture_dir = Path(__file__).parents[1] / "demo_data"
    fixtures = [
        ("incorporation_certificate", "incorporation_prompt_injection.pdf"),
        ("tax_certificate", "tax_certificate.pdf"),
        ("bank_proof", "bank_proof.pdf"),
    ]
    for doc_type, filename in fixtures:
        with (fixture_dir / filename).open("rb") as handle:
            response = client.post(
                f"/api/v1/cases/{case_id}/documents",
                data={"doc_type": doc_type},
                files={"file": (filename, handle, "application/pdf")},
            )
        assert response.status_code == 200
    client.post(f"/api/v1/cases/{case_id}/process")
    detail = client.get(f"/api/v1/cases/{case_id}").json()
    assert detail["status"] == "PENDING"
    assert detail["recommendation"] != "APPROVED"


def test_duplicate_vendor_identifiers_are_escalated(client):
    from pathlib import Path

    create_case(client)
    second_case_id = create_case(client)
    fixture_dir = Path(__file__).parents[1] / "demo_data"
    for doc_type, filename in [
        ("incorporation_certificate", "incorporation_certificate.pdf"),
        ("tax_certificate", "tax_certificate.pdf"),
        ("bank_proof", "bank_proof.pdf"),
    ]:
        with (fixture_dir / filename).open("rb") as handle:
            response = client.post(
                f"/api/v1/cases/{second_case_id}/documents",
                data={"doc_type": doc_type},
                files={"file": (filename, handle, "application/pdf")},
            )
        assert response.status_code == 200
    client.post(f"/api/v1/cases/{second_case_id}/process")
    detail = client.get(f"/api/v1/cases/{second_case_id}").json()
    duplicate_rules = {item["rule_id"] for item in detail["validations"] if item["outcome"] == "REVIEW"}
    assert "DUP-001" in duplicate_rules
    assert "DUP-002" in duplicate_rules
