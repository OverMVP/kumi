"""Run with python -I tests/wow-mock/test_smoke.py in the SDK directory."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


class SmokeTests(unittest.TestCase):
    def test_only_invocations_fail_the_smoke_run(self):
        with tempfile.TemporaryDirectory(dir="build") as directory:
            folder = Path(directory) / "Sample"
            folder.mkdir()
            (folder / "Sample.toc").write_text("Sample.lua\n", encoding="utf-8")
            source = 'local f = CreateFrame("Frame")\nlocal method = f.UnknownMethod\n'
            for call in (False, True):
                with self.subTest(call=call):
                    (folder / "Sample.lua").write_text(source + ("method(f)" if call else ""), encoding="utf-8")
                    result = subprocess.run(
                        [sys.executable, "-I", str(Path(__file__).with_name("smoke.py")), directory],
                        text=True, capture_output=True, check=False,
                    )
                    self.assertEqual(result.returncode, int(call), result.stderr)
                    self.assertEqual("UnknownMethod=1" in result.stdout, call, result.stdout)


if __name__ == "__main__":
    unittest.main()
