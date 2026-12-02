from pathlib import Path

import pymupdf


class DocumentReadError(Exception):
    pass


def extract_native_text(path: str) -> tuple[str, int]:
    """Extract selectable PDF text. Scanned PDFs return low text and need an OCR adapter."""
    file_path = Path(path)
    if file_path.suffix.lower() == ".txt":
        return file_path.read_text(encoding="utf-8", errors="replace"), 1
    if file_path.suffix.lower() != ".pdf":
        raise DocumentReadError("This MVP currently accepts PDF and TXT documents only.")
    try:
        with pymupdf.open(file_path) as pdf:
            pages = [page.get_text("text") for page in pdf]
            return "\n".join(pages).strip(), len(pdf)
    except Exception as exc:  # includes malformed and password-protected PDFs
        raise DocumentReadError("PDF could not be read; it may be corrupt or password-protected.") from exc
