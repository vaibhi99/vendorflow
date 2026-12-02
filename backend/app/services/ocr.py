from pathlib import Path

from app.core.config import settings


class OCRNotConfigured(RuntimeError):
    pass


def extract_with_azure_document_intelligence(path: str) -> str:
    """Optional OCR/layout fallback. Requires Azure endpoint, key and optional SDK extra."""
    if not settings.documentintelligence_endpoint or not settings.documentintelligence_api_key:
        raise OCRNotConfigured("Azure Document Intelligence is not configured.")
    try:
        from azure.ai.documentintelligence import DocumentIntelligenceClient
        from azure.core.credentials import AzureKeyCredential
    except ImportError as exc:
        raise OCRNotConfigured("Install the 'ocr' optional dependencies to enable Azure OCR.") from exc

    client = DocumentIntelligenceClient(
        endpoint=settings.documentintelligence_endpoint,
        credential=AzureKeyCredential(settings.documentintelligence_api_key),
    )
    with Path(path).open("rb") as handle:
        poller = client.begin_analyze_document("prebuilt-layout", body=handle)
    result = poller.result()
    return "\n".join(line.content for page in (result.pages or []) for line in (page.lines or []))
