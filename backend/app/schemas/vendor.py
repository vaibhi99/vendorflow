from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class VendorCreate(BaseModel):
    vendor_name: str = Field(min_length=2, max_length=240)
    country: str = Field(default="IN", min_length=2, max_length=2)
    registration_number: str | None = Field(default=None, max_length=100)
    gstin: str | None = Field(default=None, max_length=20)
    bank_account_holder: str | None = Field(default=None, max_length=240)
    contact_email: EmailStr | None = None

    @field_validator("registration_number", "gstin", "bank_account_holder", "contact_email", mode="before")
    @classmethod
    def blank_to_none(cls, value):
        # HTML forms send "" for untouched optional inputs; treat that as "not supplied".
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("vendor_name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        value = " ".join(value.split())
        if len(value) < 2:
            raise ValueError("Legal company name is required.")
        return value

    @field_validator("registration_number", "gstin")
    @classmethod
    def uppercase_identifier(cls, value: str | None) -> str | None:
        return value.replace(" ", "").upper() if value else value

    @field_validator("country")
    @classmethod
    def uppercase_country(cls, value: str) -> str:
        return value.strip().upper()


class ReviewRequest(BaseModel):
    reviewer: str = Field(min_length=2, max_length=120)
    reason: str = Field(min_length=3, max_length=2000)

    @field_validator("reviewer", "reason")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return value.strip()


class ReviewOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    reviewer: str
    decision: str
    reason: str
    created_at: datetime


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    doc_type: str
    original_filename: str
    sha256: str
    extraction_status: str
    created_at: datetime


class ValidationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    rule_id: str
    severity: str
    outcome: str
    message: str
    evidence: dict


class ExtractedFieldOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    document_id: int
    field_name: str
    value: str
    evidence: str
    confidence: float | None


class CommunicationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    channel: str
    subject: str
    message: str
    delivery_status: str
    created_at: datetime


class EventOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    stage: str
    status: str
    message: str
    details: dict
    created_at: datetime


class VendorOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    vendor_name: str
    country: str
    registration_number: str | None
    gstin: str | None
    bank_account_holder: str | None
    contact_email: str | None
    status: str
    processing_state: str
    recommendation: str | None
    recommendation_reason: str | None
    created_at: datetime
    updated_at: datetime
    documents: list[DocumentOut] = Field(default_factory=list)
    validations: list[ValidationOut] = Field(default_factory=list)
    events: list[EventOut] = Field(default_factory=list)
    extracted_fields: list[ExtractedFieldOut] = Field(default_factory=list)
    communications: list[CommunicationOut] = Field(default_factory=list)
    reviews: list[ReviewOut] = Field(default_factory=list)


class ActivityOut(EventOut):
    vendor_case_id: int
    vendor_name: str


class RuleOut(BaseModel):
    rule_id: str
    title: str
    category: str
    severity: str
    description: str
    rationale: str
    vendor_facing: bool


class ScenarioOut(BaseModel):
    key: str
    title: str
    vendor_name: str
    expected: str
    summary: str
    tests: str
