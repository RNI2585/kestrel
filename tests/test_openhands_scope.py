"""scripts/openhands/scope.py: what the OpenHands tester may run and where it may write."""
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts" / "openhands"))
import scope  # noqa: E402


class Commands(unittest.TestCase):
    def test_allowed(self):
        for command in (
            ["adb", "shell", "input", "tap", "10", "20"],
            ["python3", "scripts/android/screen.py", "results/anna", "01"],
            ["python3", "scripts/android/type.py", "hello"],
            ["sleep", "2"],
            ["ls", "results"],
            ["mkdir", "-p", "results/anna"],
        ):
            self.assertIsNone(scope.check_command(command), command)

    def test_refused(self):
        for command in (
            [],
            ["rm", "-rf", "results"],
            ["python3", "scripts/android/crawl.py"],
            ["python3", "evil.py"],
            ["sh", "-c", "adb shell input tap 1 1"],
            ["curl", "https://example.com"],
            ["bash", "scripts/android/run_agent.sh"],
            ["adb", "pull", "/sdcard/x", "AGENTS.md"],
            ["adb", "-s", "emulator-5554", "push", "x", "/sdcard/x"],
        ):
            self.assertIsNotNone(scope.check_command(command), command)


class Paths(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        (self.dir / "results" / "anna").mkdir(parents=True)
        (self.dir / "briefs").mkdir()
        (self.dir / "AGENT_BRIEF.md").write_text("brief", encoding="utf-8")
        self.old = (scope.ROOT, scope.RESULTS)
        scope.ROOT = self.dir
        scope.RESULTS = (self.dir / "results" / "anna").resolve()

    def tearDown(self):
        scope.ROOT, scope.RESULTS = self.old

    def test_write_inside_results(self):
        target = scope.resolve_path("results/anna/report.md", write=True)
        self.assertEqual(target, self.dir / "results" / "anna" / "report.md")
        self.assertEqual(
            scope.resolve_path("findings.json", write=True),
            self.dir / "results" / "anna" / "findings.json",
        )

    def test_write_outside_results_refused(self):
        for path in ("../AGENTS.md", "/tmp/escape.txt", "results/anna/../../AGENTS.md"):
            with self.assertRaises(ValueError, msg=path):
                scope.resolve_path(path, write=True)

    def test_reads(self):
        for path in ("AGENT_BRIEF.md", "briefs/reproduce.md", "results/anna/report.md"):
            self.assertTrue(str(scope.resolve_path(path, write=False)).startswith(str(self.dir)))
        for path in ("package.json", "/etc/passwd", "../outside"):
            with self.assertRaises(ValueError, msg=path):
                scope.resolve_path(path, write=False)

    def test_screenshot_data_url(self):
        png = self.dir / "results" / "anna" / "01.png"
        png.write_bytes(b"\x89PNG\r\n\x1a\n")
        url = scope.screenshot_data_url(["python3", "scripts/android/screen.py", "results/anna", "01"])
        self.assertTrue(url.startswith("data:image/png;base64,"))
        self.assertIsNone(scope.screenshot_data_url(["python3", "scripts/android/screen.py", "results/anna", "02"]))
        self.assertIsNone(scope.screenshot_data_url(["adb", "shell", "ls"]))


if __name__ == "__main__":
    unittest.main()
