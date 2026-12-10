from pathlib import Path


def extract_text(path: str, original_name: str) -> str:
    ext = Path(original_name).suffix.lower()
    try:
        if ext == ".txt":
            return Path(path).read_text(encoding="utf-8", errors="ignore")[:50000]
        if ext == ".pdf":
            from pypdf import PdfReader
            reader = PdfReader(path)
            return "\n".join((page.extract_text() or "") for page in reader.pages)[:50000]
        if ext == ".docx":
            from docx import Document
            doc = Document(path)
            return "\n".join(p.text for p in doc.paragraphs)[:50000]
        if ext == ".xlsx":
            from openpyxl import load_workbook
            wb = load_workbook(path, read_only=True, data_only=True)
            chunks = []
            for ws in wb.worksheets:
                chunks.append(f"Лист: {ws.title}")
                for row in ws.iter_rows(values_only=True):
                    values = [str(value) for value in row if value is not None]
                    if values:
                        chunks.append(" | ".join(values))
            return "\n".join(chunks)[:50000]
    except Exception:
        return ""
    return ""
