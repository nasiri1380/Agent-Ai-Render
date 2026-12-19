import importlib.util
import tempfile
import unittest
import zipfile
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().parents[1] / "extract.py"
SPEC = importlib.util.spec_from_file_location("agent_extract", MODULE_PATH)
extract = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(extract)


class ArchiveValidationTests(unittest.TestCase):
    def make_zip(self, path, entries):
        with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for name, data in entries:
                archive.writestr(name, data)

    def test_accepts_normal_archive(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "normal.zip"
            self.make_zip(path, [("hello.txt", "hello world")])
            extract.validate_archive(path)

    def test_rejects_too_many_entries(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "many.zip"
            self.make_zip(path, [("a.txt", "a"), ("b.txt", "b")])
            original = extract.MAX_ARCHIVE_ENTRIES
            try:
                extract.MAX_ARCHIVE_ENTRIES = 1
                with self.assertRaisesRegex(RuntimeError, "فایل‌های بیش از حد"):
                    extract.validate_archive(path)
            finally:
                extract.MAX_ARCHIVE_ENTRIES = original

    def test_rejects_expanded_size_over_limit(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "large.zip"
            self.make_zip(path, [("large.txt", "x" * 2048)])
            original = extract.MAX_ARCHIVE_UNCOMPRESSED
            try:
                extract.MAX_ARCHIVE_UNCOMPRESSED = 1024
                with self.assertRaisesRegex(RuntimeError, "حجم بازشده"):
                    extract.validate_archive(path)
            finally:
                extract.MAX_ARCHIVE_UNCOMPRESSED = original

    def test_rejects_suspicious_compression_ratio(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "ratio.zip"
            self.make_zip(path, [("repeat.txt", "A" * (2 * 1024 * 1024))])
            with self.assertRaisesRegex(RuntimeError, "ZIP bomb"):
                extract.validate_archive(path)

    def test_rejects_corrupt_zip(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "broken.zip"
            path.write_bytes(b"not a zip")
            with self.assertRaisesRegex(RuntimeError, "آرشیو معتبر نیست"):
                extract.validate_archive(path)


if __name__ == "__main__":
    unittest.main()
