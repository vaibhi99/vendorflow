from app.services.normalization import normalize_company_name


def test_legal_suffix_normalization():
    assert normalize_company_name("Aster Technologies Private Limited") == "ASTER TECHNOLOGIES PVT LTD"
    assert normalize_company_name("ASTER TECHNOLOGIES PVT. LTD.") == "ASTER TECHNOLOGIES PVT LTD"
