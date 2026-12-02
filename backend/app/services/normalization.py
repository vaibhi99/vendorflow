import re
import unicodedata

_SUFFIXES = {
    "PRIVATE LIMITED": "PVT LTD",
    "PRIVATE LTD": "PVT LTD",
    "PRIVATELIMITED": "PVT LTD",
    "LIMITED": "LTD",
    "INCORPORATED": "INC",
}


def normalize_company_name(value: str | None) -> str:
    if not value:
        return ""
    text = unicodedata.normalize("NFKC", value).upper().strip()
    text = re.sub(r"[^A-Z0-9 ]+", " ", text)
    text = " ".join(text.split())
    for suffix, replacement in _SUFFIXES.items():
        if text.endswith(suffix):
            text = text[: -len(suffix)].strip() + " " + replacement
            break
    return " ".join(text.split())
