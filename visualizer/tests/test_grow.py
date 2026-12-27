import json
import sys
from unittest import TestCase

from django.conf import settings

sys.path.append(str(settings.BASE_DIR / "static/py"))
import grow  # noqa: E402
import tracer  # noqa: E402

BUBBLE = """def bubble(nums):
    for end in range(len(nums) - 1, 0, -1):
        for j in range(end):
            if nums[j] > nums[j + 1]:
                nums[j], nums[j + 1] = nums[j + 1], nums[j]
    return nums


print(bubble([6, 2, 9, 1, 5]))
"""


def points(source, index=0):
    return {p["size"]: p["lines"] for p in grow.study(source, index) if "size" in p}


class InputTests(TestCase):
    def kinds(self, source):
        return [(c["name"], c["kind"], c["size"]) for c in grow.inputs(source)]

    def test_finds_what_could_grow(self):
        self.assertEqual(self.kinds(BUBBLE), [("nums", "list", 5)])
        self.assertEqual(self.kinds("def f(n): pass\nf(12)\n"), [("n", "number", 12)])
        self.assertEqual(self.kinds("word = 'hello'\nsize = 4\n"), [("word", "text", 5), ("size", "number", 4)])
        self.assertEqual(self.kinds("g = {'A': ['B'], 'B': ['A', 'C'], 'C': []}\n"), [("g", "graph", 3)])
        self.assertEqual(self.kinds("for v in [5, 3, 8]:\n    print(v)\n"), [(None, "list", 3)])

    def test_finds_lists_the_program_builds(self):
        for source, size in (
            ("a = [i for i in range(1, 10)]", 9), ("a = [0] * 12", 12), ("a = list(range(5))", 5), ("a = 'ab' * 6", 6),
            ("def f(a): pass\nf([i * 2 for i in range(8)])", 8), ("a = sorted(set(range(-3, 4)))", 7),
        ):
            with self.subTest(source=source):
                self.assertEqual(self.kinds(source), [("a", "length", size)])
        self.assertEqual(self.kinds("print(sum(range(10)))"), [])
        # From a bug report: the loop is twice as long as the list.
        found = points("a = [i for i in range(1, 10)]\nb = []\nfor i in range(2 * len(a)):\n    b.append(i)\nprint(a is b)\n")
        self.assertGreater(len(found), 10)
        self.assertAlmostEqual(found[2048] / found[1024], 2, delta=0.05)

    def test_leaves_the_rest_alone(self):
        for source in ("print('hello')", "def f():\n    return [1, 2, 3]\n", "x = {'a': 1}", "print(' > '.join(['a']))", "def f(", ""):
            with self.subTest(source=source):
                self.assertEqual(grow.inputs(source), [])

    def test_longer_ones_keep_their_nature(self):
        make = lambda old, kind, size=50: grow.bigger(old, kind, size)
        self.assertEqual(make([1, 4, 9], "list"), sorted(set(make([1, 4, 9], "list"))))
        self.assertEqual(make([9, 4, 1], "list"), sorted(make([9, 4, 1], "list"), reverse=True))
        self.assertLessEqual(set(make([2, 1, 2, 5], "list")), set(range(1, 6)))
        self.assertLess(min(make([3, -2, 4], "list")), 0)
        self.assertEqual(len(set(make(["b", "a"], "list"))), 50)
        word = make("racecar", "text")
        self.assertEqual(word, word[::-1])
        self.assertEqual(make("{[()]}", "text").count("("), make("{[()]}", "text").count(")"))
        self.assertEqual([len(row) for row in make([[1, 0], [0, 1]], "grid", 7)], [7] * 7)
        self.assertEqual(make([3, 1, 2], "list"), make([3, 1, 2], "list"))

    def test_graphs_stay_the_kind_they_were(self):
        both = grow.bigger({"A": ["B"], "B": ["A", "C"], "C": ["B"]}, "graph", 40)
        self.assertTrue(all(a in both[b] for a, near in both.items() for b in near))
        one_way = grow.bigger({"A": {"B": 4}, "B": {"C": 1}, "C": {}}, "graph", 40)
        order = list(one_way)
        self.assertEqual(len(order), 40)
        self.assertTrue(all(order.index(a) < order.index(b) for a, near in one_way.items() for b in near), "no loops")
        pairs = grow.bigger({"A": [("B", 2)], "B": [("C", 3)], "C": []}, "graph", 20)
        self.assertTrue(all(isinstance(link, tuple) and link[0] in pairs for near in pairs.values() for link in near))


class CountTests(TestCase):
    def test_counts_the_lines_that_run(self):
        code = compile("a = 1\nfor i in range(3):\n    a += i\n", tracer.FILENAME, "exec")
        self.assertEqual(grow.count("", code), 1 + 4 + 3)

    def test_a_sort_grows_with_the_square(self):
        found = points(BUBBLE)
        self.assertGreater(len(found), 10)
        self.assertAlmostEqual(found[256] / found[128], 4, delta=0.2)

    def test_runaway_programs_are_stopped(self):
        end = list(grow.study("nums = [1, 2, 3]\nwhile True:\n    pass\n", 0))
        self.assertEqual(end, [{"done": True, "why": "lines"}])
        fast = points("def fib(n):\n    return n if n < 2 else fib(n - 1) + fib(n - 2)\nfib(5)\n")
        self.assertGreaterEqual(len(fast), 6)

    def test_everything_is_put_back(self):
        before = sys.stdout, sys.stdin, sys.gettrace(), sys.modules["__main__"]
        list(grow.study("import time\ndef f(a):\n    print(a)\n    time.sleep(9)\nf([1, 2, 3])\n", 0))
        self.assertEqual((sys.stdout, sys.stdin, sys.gettrace(), sys.modules["__main__"]), before)

    def test_errors_end_the_study(self):
        end = list(grow.study("def f(a):\n    return 1 / 0\nf([1, 2])\n", 0))
        self.assertEqual(end, [{"done": True, "why": "ZeroDivisionError"}])

    def test_json(self):
        self.assertEqual(json.loads(grow.inputs_json("x = [1, 2]"))[0]["kind"], "list")
        self.assertTrue(json.loads(list(grow.study_json("x = [1, 2]", 0))[-1])["done"])
