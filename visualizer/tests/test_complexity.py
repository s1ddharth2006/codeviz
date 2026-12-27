import json
import sys
from unittest import TestCase

from django.conf import settings

from .complexity_cases import CASES

sys.path.append(str(settings.BASE_DIR / "static/py"))
import complexity  # noqa: E402
import growth  # noqa: E402

# Walking a grid's edges inwards: it doesn't see that both sides shrink together.
KNOWN_MISSES = {"spiral matrix"}


class GuessTests(TestCase):
    def test_guesses(self):
        for name, times, spaces, code in CASES:
            with self.subTest(program=name):
                guess = complexity.guess(code)
                right = guess["time"] in times and guess["space"] in spaces
                self.assertEqual(right, name not in KNOWN_MISSES, (guess["time"], guess["space"]))

    def test_reasons_point_at_lines(self):
        guess = complexity.guess("def f(nums):\n    for a in nums:\n        for b in nums:\n            print(a, b)\n")
        self.assertEqual([(r["line"], r["text"]) for r in guess["why_time"]], [(2, "this loop runs n times"), (3, "this loop runs n times, inside that one")])
        self.assertEqual(guess["sizes"], ["n is the length of nums"])

    def test_each_function_gets_its_own_guess(self):
        guess = complexity.guess("def one(a):\n    return a[0]\ndef all_(a):\n    return sorted(a)\nnums = [3, 1]\none(nums)\nall_(nums)\n")
        self.assertEqual([(f["name"], f["time"]) for f in guess["functions"]], [("one", "O(1)"), ("all_", "O(n log n)")])
        self.assertEqual(guess["time"], "O(n log n)")

    def test_legends_only_name_letters_that_are_shown(self):
        for name, _, _, code in CASES:
            guess = complexity.guess(code)
            shown = " ".join([guess["time"], guess["space"], *(r["text"] for r in guess["why_time"] + guess["why_space"])])
            for line in guess["sizes"]:
                with self.subTest(program=name, line=line):
                    self.assertRegex(shown, rf"(?<![a-zA-Z]){line[0]}(?![a-zA-Z])")
            self.assertNotIn("runs 1 times", shown)

    def test_odd_code_never_crashes(self):
        odd = (
            "", "x = 1", "class A: pass", "import os\nos.x.y().z[1](2)", "a = b = lambda *x, **k: x\na(1)(2)",
            "def f(*a, **k):\n    return f(*a)\nf(1)", "def a(): b()\ndef b(): a()\na()", "x = [*range(5)]\ny = {**{}}",
            "while True: pass", "async def f():\n    async for x in y: await x", "match 5:\n    case [a, *b]: pass\n    case _: pass",
            "(lambda n: n)(5)", "x[1][2][3] = 5", "del x", "def f(n):\n    q = yield n\n    return f(q)", "for a, (b, *c) in z: pass",
        )
        for code in odd:
            with self.subTest(code=code):
                self.assertTrue(json.loads(complexity.guess_json(code))["time"].startswith("O("))
        self.assertEqual(complexity.guess_json("def f("), "null")


class GrowthTests(TestCase):
    def test_sums(self):
        n, m = growth.size("n"), growth.size("m")
        self.assertEqual(growth.add(n, growth.ONE), n)
        self.assertEqual(growth.add(n, growth.mul(n, n)), growth.mul(n, n))
        self.assertEqual(len(growth.add(n, m)), 2)
        self.assertEqual(growth.add(growth.mul(n, growth.log(n)), n), growth.mul(n, growth.log(n)))
        self.assertGreater(growth.score(growth.exponential(n, 2)), growth.score(growth.power(n, 9)))
        self.assertGreater(growth.score(growth.exponential(n, growth.FACTORIAL)), growth.score(growth.exponential(n, 3)))
        self.assertEqual(growth.replace(growth.mul(n, n), {"n": m}), growth.mul(m, m))
        self.assertEqual(growth.replace(n, {"n": growth.ONE}), growth.ONE)
