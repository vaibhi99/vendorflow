from datetime import UTC, datetime

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def utcnow() -> datetime:
    return datetime.now(UTC)


class VendorCase(Base):
    __tablename__ = "vendor_cases"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    vendor_name: Mapped[str] = mapped_column(String(240), index=True)
    country: Mapped[str] = mapped_column(String(2), default="IN")
    registration_number: Mapped[str | None] = mapped_column(String(100), index=True, nullable=True)
    gstin: Mapped[str | None] = mapped_column(String(20), nullable=True)
    bank_account_holder: Mapped[str | None] = mapped_column(String(240), nullable=True)
    contact_email: Mapped[str | None] = mapped_column(String(320), nullable=True)
    status: Mapped[str] = mapped_column(String(30), default="PENDING", index=True)
    processing_state: Mapped[str] = mapped_column(String(30), default="IDLE", index=True)
    recommendation: Mapped[str | None] = mapped_column(String(40), nullable=True)
    recommendation_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    documents: Mapped[list["Document"]] = relationship(back_populates="vendor_case", cascade="all, delete-orphan",
                                                   order_by="Document.id")
    validations: Mapped[list["ValidationResult"]] = relationship(back_populates="vendor_case", cascade="all, delete-orphan",
                                                   order_by="ValidationResult.id")
    events: Mapped[list["WorkflowEvent"]] = relationship(back_populates="vendor_case", cascade="all, delete-orphan",
                                                   order_by="WorkflowEvent.id")
    reviews: Mapped[list["ReviewDecision"]] = relationship(back_populates="vendor_case", cascade="all, delete-orphan",
                                                   order_by="ReviewDecision.id")
    extracted_fields: Mapped[list["ExtractedField"]] = relationship(back_populates="vendor_case", cascade="all, delete-orphan",
                                                   order_by="ExtractedField.id")
    communications: Mapped[list["Communication"]] = relationship(back_populates="vendor_case", cascade="all, delete-orphan",
                                                   order_by="Communication.id")


class Document(Base):
    __tablename__ = "documents"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    vendor_case_id: Mapped[int] = mapped_column(ForeignKey("vendor_cases.id", ondelete="CASCADE"), index=True)
    doc_type: Mapped[str] = mapped_column(String(50))
    original_filename: Mapped[str] = mapped_column(String(255))
    storage_path: Mapped[str] = mapped_column(String(600))
    sha256: Mapped[str] = mapped_column(String(64), index=True)
    extracted_text: Mapped[str | None] = mapped_column(Text, nullable=True)
    extraction_status: Mapped[str] = mapped_column(String(30), default="NOT_PROCESSED")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    vendor_case: Mapped[VendorCase] = relationship(back_populates="documents")


class ValidationResult(Base):
    __tablename__ = "validation_results"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    vendor_case_id: Mapped[int] = mapped_column(ForeignKey("vendor_cases.id", ondelete="CASCADE"), index=True)
    rule_id: Mapped[str] = mapped_column(String(80), index=True)
    severity: Mapped[str] = mapped_column(String(20))
    outcome: Mapped[str] = mapped_column(String(20))
    message: Mapped[str] = mapped_column(Text)
    evidence: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    vendor_case: Mapped[VendorCase] = relationship(back_populates="validations")


class WorkflowEvent(Base):
    __tablename__ = "workflow_events"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    vendor_case_id: Mapped[int] = mapped_column(ForeignKey("vendor_cases.id", ondelete="CASCADE"), index=True)
    stage: Mapped[str] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(30))
    message: Mapped[str] = mapped_column(Text)
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    vendor_case: Mapped[VendorCase] = relationship(back_populates="events")


class ExtractedField(Base):
    __tablename__ = "extracted_fields"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    vendor_case_id: Mapped[int] = mapped_column(ForeignKey("vendor_cases.id", ondelete="CASCADE"), index=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    field_name: Mapped[str] = mapped_column(String(80), index=True)
    value: Mapped[str] = mapped_column(Text)
    evidence: Mapped[str] = mapped_column(Text, default="")
    confidence: Mapped[float | None] = mapped_column(nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    vendor_case: Mapped[VendorCase] = relationship(back_populates="extracted_fields")


class Communication(Base):
    __tablename__ = "communications"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    vendor_case_id: Mapped[int] = mapped_column(ForeignKey("vendor_cases.id", ondelete="CASCADE"), index=True)
    channel: Mapped[str] = mapped_column(String(20), default="EMAIL")
    subject: Mapped[str] = mapped_column(String(240))
    message: Mapped[str] = mapped_column(Text)
    delivery_status: Mapped[str] = mapped_column(String(30), default="DRAFT")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    vendor_case: Mapped[VendorCase] = relationship(back_populates="communications")


class ReviewDecision(Base):
    __tablename__ = "review_decisions"
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    vendor_case_id: Mapped[int] = mapped_column(ForeignKey("vendor_cases.id", ondelete="CASCADE"), index=True)
    reviewer: Mapped[str] = mapped_column(String(120))
    decision: Mapped[str] = mapped_column(String(20))
    reason: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    vendor_case: Mapped[VendorCase] = relationship(back_populates="reviews")
