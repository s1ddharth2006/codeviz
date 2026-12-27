import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from unittest import TestCase

from django.conf import settings

from .programs import PROGRAMS

TRACE = "import sys, tracer; print(tracer.run_json(sys.stdin.read()))"


def python(code, stdin=""):
    env = {**os.environ, "PYTHONPATH": str(settings.BASE_DIR / "static/py"), "PYTHONUTF8": "1"}
    done = subprocess.run(
        [sys.executable, "-B", "-c", code],
        input=stdin, capture_output=True, encoding="utf-8", env=env, timeout=60,
    )
    return done.stdout


class ProgramTests(TestCase):
    """Being watched must not change what a program does."""

    def test_output_matches_ordinary_python(self):
        with ThreadPoolExecutor(4) as pool:
            expected = pool.map(python, PROGRAMS.values())
            traced = pool.map(lambda source: python(TRACE, source), PROGRAMS.values())
            for name, want, got in zip(PROGRAMS, expected, traced):
                with self.subTest(program=name):
                    result = json.loads(got)
                    self.assertIsNone(result["error"])
                    self.assertEqual(result["stdout"], want)
                    self.assertTrue(want, "the program should print something")
                    self.assertTrue(result["steps"])
