"""Prints the text of the PDF on standard input as JSON, page by page.

Usage: pdf_text.py MAX_CHARS < file.pdf
"""

from __future__ import annotations

import json
import sys

import pypdfium2 as pdfium

MAX_MEMORY_BYTES = 1024**3


def read_text(data: bytes, max_chars: int) -> dict[str, object]:
    document = pdfium.PdfDocument(data)
    try:
        pages: list[str] = []
        for page in document:
            text = page.get_textpage().get_text_bounded()
            pages.append(text.replace("\r\n", "\n").strip())
            max_chars -= len(pages[-1])
            if max_chars <= 0:
                break
        title = document.get_metadata_dict().get("Title", "")
        return {"title": title, "pageCount": len(document), "pages": pages}
    finally:
        document.close()


def limit_memory() -> None:
    """A small file can unpack to a huge one. Only Linux enforces this limit."""
    if sys.platform == "linux":
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (MAX_MEMORY_BYTES, MAX_MEMORY_BYTES))


if __name__ == "__main__":
    limit_memory()
    json.dump(read_text(sys.stdin.buffer.read(), int(sys.argv[1])), sys.stdout)
