import importlib.util
import json
from unittest import TestCase, skipUnless

from django.conf import settings

HAS_JEDI = importlib.util.find_spec("jedi") is not None


@skipUnless(HAS_JEDI, "needs requirements-dev.txt")
class CompletionTests(TestCase):
    @classmethod
    def setUpClass(cls):
        spec = importlib.util.spec_from_file_location("complete", settings.BASE_DIR / "static/py/complete.py")
        cls.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.module)

    def suggest(self, code):
        """Suggestions with the cursor at the end of the code."""
        lines = code.split("\n")
        return dict(json.loads(self.module.complete(code, len(lines), len(lines[-1]))))

    def test_every_kind_of_thing_gets_suggestions(self):
        cases = {
            "list.": ["append", "pop", "sort", "insert"],
            "nums = [3, 1]\nnums.": ["append", "pop", "reverse"],
            "text = 'a b'\ntext.": ["split", "upper", "join"],
            "text = 'a b'\ntext.split()[0].": ["strip"],
            "d = {}\nd.": ["get", "items", "setdefault"],
            "s = {1}\ns.": ["add", "union"],
            "n = 5\nn.": ["bit_length"],
            "import math\nmath.": ["sqrt", "pi"],
            "from collections import deque\nq = deque()\nq.": ["appendleft", "popleft"],
            "import heapq\nheapq.heap": ["heappush", "heapify"],
            "from collections import Cou": ["Counter"],
            "impor": ["import"],
            "pri": ["print"],
            "sorted([1], ": ["key=", "reverse="],
            "def f(names: list[str]):\n    for n in names:\n        n.": ["title"],
            "class Dog:\n    def __init__(self):\n        self.name = 'x'\n    def bark(self): pass\nDog().": ["name", "bark"],
            "class Dog:\n    def bark(self): pass\n    def run(self):\n        self.": ["bark", "run"],
            "total = 0\ndef add_up(xs): pass\nad": ["add_up"],
        }
        for code, wanted in cases.items():
            with self.subTest(code=code):
                found = self.suggest(code)
                self.assertEqual([name for name in wanted if name not in found], [])

    def test_kinds(self):
        self.assertEqual(self.suggest("[].")["append"], "method")
        self.assertEqual(self.suggest("import math\nmath.")["sqrt"], "function")
        self.assertEqual(self.suggest("whil")["while"], "keyword")
        self.assertEqual(self.suggest("sorted([1], ")["key="], "argument")
        self.assertEqual(self.suggest("def f(nums):\n    nu")["nums"], "variable")

    def test_half_written_code_never_raises(self):
        for code in ("", "def f(", "class", "x = [1, 2\ny.", "if True:\n  a.\n", "'''", "import ", ")]}.", "a..b."):
            with self.subTest(code=code):
                self.assertIsInstance(self.suggest(code), dict)

    def test_help_for_a_suggestion(self):
        names = [name for name, _ in json.loads(self.module.complete("[].", 1, 3))]
        place = names.index("append")
        help_text = json.loads(self.module.describe(place, "append"))
        self.assertIn("append(", help_text["calls"][0])
        self.assertIn("end of the list", help_text["text"])
        self.assertIsNone(json.loads(self.module.describe(place, "pop")))
        self.module.complete("def f(size=3): pass\nf(", 2, 2)
        names = [c.name_with_symbols for c in self.module.found]
        self.assertEqual(json.loads(self.module.describe(names.index("size="), "size="))["calls"], ["size=3"])
        self.assertIsNone(json.loads(self.module.describe(9999, "append")))
