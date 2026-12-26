import json
import subprocess
import sys
import unittest
from pathlib import Path

import pymupdf

SCRIPT = Path(__file__).parents[1] / "src" / "pdf_text.py"


def create_pdf(texts: list[str]) -> bytes:
    document = pymupdf.open()
    for text in texts:
        document.new_page().insert_text((72, 72), text)
    document.set_metadata({"title": "Tides"})
    return document.tobytes()


def run(data: bytes, max_chars: int) -> subprocess.CompletedProcess[bytes]:
    return subprocess.run(
        [sys.executable, str(SCRIPT), str(max_chars)], input=data, capture_output=True, check=False
    )


class PdfTextTests(unittest.TestCase):
    def test_reads_every_page(self) -> None:
        result = json.loads(run(create_pdf(["Neap tide", "", "Spring tide"]), 1_000).stdout)
        self.assertEqual(
            result, {"title": "Tides", "pageCount": 3, "pages": ["Neap tide", "", "Spring tide"]}
        )

    def test_stops_after_enough_text(self) -> None:
        result = json.loads(run(create_pdf(["Neap tide", "Spring tide"]), 5).stdout)
        self.assertEqual((result["pageCount"], result["pages"]), (2, ["Neap tide"]))

    def test_fails_for_something_else(self) -> None:
        self.assertNotEqual(run(b"<html>", 5).returncode, 0)


if __name__ == "__main__":
    unittest.main()
