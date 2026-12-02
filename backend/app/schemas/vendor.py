from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class VendorCreate(BaseModel):
    vendor_name: str = Field(min_length=2, max_length=240)
    country: str = Field(default="IN", min_length=2, max_length=2)
    registration_number: str | None = Field(default=None, max_length=100)
    gstin: str | None = Field(default=None, max_length=20)
    bank_account_holder: str | None = Field(default=None, max_length=240)
    contact_email: EmailStr | None = None

    @field_validator("country")
    @classmethod
    def uppercase_country(cls, value: str) -> str:
        return value.strip().upper()


class ReviewRequest(BaseModel):
    reviewer: str = Field(min_length=2, max_length=120)
    reason: str = Field(min_length=3, max_length=2000)


class DocumentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    doc_type: str
    original_filename: str
    sha256: str
    extraction_status: str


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
