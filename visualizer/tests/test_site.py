import base64
import hashlib
import html
import io
import re
import tempfile
from pathlib import Path

from django.conf import settings
from django.core.management import CommandError, call_command
from django.test import SimpleTestCase


class SiteTests(SimpleTestCase):
    """The copy that build_site makes for GitHub Pages."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(folder.cleanup)
        cls.site = Path(folder.name) / "site"
        call_command("build_site", output=cls.site, stdout=io.StringIO())
        cls.page = (cls.site / "index.html").read_text(encoding="utf-8")
        cls.frame = (cls.site / "frame.html").read_text(encoding="utf-8")

    def policy(self, page):
        content = re.search(r'http-equiv="Content-Security-Policy" content="([^"]+)"', page)[1]
        return dict(d.strip().split(" ", 1) for d in html.unescape(content).split(";"))

    def test_it_works_in_any_folder(self):
        addresses = re.findall(r'(?:href|src|data-(?:worker|tracer|growth|complexity|grow|completer|complete|frame))="([^"#]+)"', self.page)
        ours = [a for a in addresses if not a.startswith("https://cdn.jsdelivr.net/")]
        self.assertGreater(len(ours), 40)
        for address in ours:
            with self.subTest(address=address):
                self.assertNotRegex(address, r"^(/|https?:)")
                self.assertTrue((self.site / address).is_file())

    def test_every_import_is_there(self):
        for script in self.site.rglob("*.js"):
            for name in re.findall(r'^(?:import|export) .*from "([^"]+)"', script.read_text(encoding="utf-8"), re.M):
                with self.subTest(script=script.name, name=name):
                    self.assertTrue((script.parent / name).resolve().is_file())

    def test_nothing_from_the_server_is_left(self):
        self.assertNotIn("csrf", self.page)
        self.assertNotIn("{%", self.page + self.frame)
        self.assertEqual({p.name for p in self.site.iterdir()}, {"index.html", "frame.html", "static"})

    def test_the_page_carries_its_security_policy(self):
        policy = self.policy(self.page)
        self.assertEqual(policy["worker-src"], "'none'")
        self.assertEqual(policy["connect-src"], "'self'")
        self.assertNotIn("unsafe", str(policy))
        self.assertLess(self.page.index("Content-Security-Policy"), self.page.index("<script"))

    def test_the_code_people_run_only_reaches_pyodide(self):
        policy = self.policy(self.frame)
        script = re.search(r"<script>(.*?)</script>", self.frame, re.S)[1]
        digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
        self.assertEqual(
            policy,
            {
                "default-src": "'none'",
                "script-src": f"'sha256-{digest}' {settings.PYODIDE_URL} 'wasm-unsafe-eval'",
                "connect-src": settings.PYODIDE_URL,
                "worker-src": "blob:",
            },
        )

    def test_it_never_clears_a_folder_it_did_not_make(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "mine.txt").write_text("keep")
            with self.assertRaises(CommandError):
                call_command("build_site", output=Path(folder))
            self.assertEqual((Path(folder) / "mine.txt").read_text(), "keep")
