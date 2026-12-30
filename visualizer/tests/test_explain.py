import json
import sys

from django.conf import settings
from django.test import SimpleTestCase

sys.path.insert(0, str(settings.BASE_DIR / "static" / "py"))

import explain  # noqa: E402
import tracer  # noqa: E402

from .programs import PROGRAMS  # noqa: E402


class ExplainTests(SimpleTestCase):
    def at(self, source, line, scope="<module>"):
        made = explain.explain(source)
        index = made["at"].get(scope, {}).get(line)
        return None if index is None else made["shapes"][index]

    def test_each_statement_is_found_by_function_and_line(self):
        source = "x = 1\ndef f(a, *rest):\n    x = a\n    def g():\n        return x\n    return g\nclass A:\n    def m(self, n):\n        return n\n"
        self.assertEqual(self.at(source, 1)["k"], "set")
        self.assertEqual(self.at(source, 3, "f")["value"]["id"], "a")
        self.assertEqual(self.at(source, 5, "f.<locals>.g")["k"], "return")
        self.assertEqual(self.at(source, 9, "A.m")["k"], "return")
        self.assertIsNone(self.at(source, 3))
        self.assertEqual(explain.explain(source)["params"], {"f": ["a", "rest"], "f.<locals>.g": [], "A.m": ["n"]})

    def test_the_scopes_are_the_ones_the_tracer_writes(self):
        source = "class A:\n    def m(self):\n        def g():\n            return 1\n        return g()\nA().m()\n"
        scopes = {step["stack"][-1]["scope"] for step in tracer.run(source)["steps"]}
        self.assertEqual(scopes, set(explain.explain(source)["at"]))

    def test_a_line_with_several_statements_is_left_out(self):
        self.assertIsNone(self.at("a = 1; b = 2; c = 3\n", 1))
        self.assertTrue(self.at("if a: b = 2\n", 1)["inline"])

    def test_a_statement_covers_all_its_lines(self):
        source = "x = [\n    1,\n    2,\n]\ny = 1\n"
        self.assertEqual({self.at(source, n)["first"] for n in range(1, 5)}, {1})
        self.assertEqual(self.at(source, 5)["first"], 5)

    def test_names_the_program_reuses_are_not_builtins(self):
        self.assertEqual(self.at("n = len(x)\n", 1)["value"]["k"], "len")
        self.assertEqual(self.at("def len(x):\n    return 1\nn = len(x)\n", 3)["value"]["k"], "call")
        self.assertEqual(self.at("from tools import *\nn = len(x)\n", 2)["value"]["k"], "call")

    def test_a_name_that_is_used_again_is_not_trusted(self):
        self.assertEqual(explain.explain("def f(): pass\ndef g(): pass\ng = 1\n")["once"], ["f"])

    def test_objects_that_can_count_as_false_are_known(self):
        source = "class A: pass\nclass B(A): pass\nclass C:\n    def __len__(self):\n        return 0\nclass D(C): pass\nclass E(list): pass\n"
        self.assertEqual(explain.explain(source)["solid"], ["A", "B"])

    def test_a_form_feed_does_not_shift_the_lines(self):
        self.assertEqual(self.at("x = 1\n\x0c\ny = first + 1\n", 3)["t"], "first + 1")

    def test_a_long_chain_stays_shallow(self):
        def depth(tree):
            return 1 + max((depth(v) for v in (tree.values() if isinstance(tree, dict) else tree) if isinstance(v, (dict, list))), default=0)

        self.assertLess(depth(self.at("x = " + "+".join(["1"] * 200), 1)), 80)

    def test_any_program_can_be_read(self):
        for name, source in PROGRAMS.items():
            with self.subTest(name):
                self.assertIsInstance(json.loads(explain.explain_json(source)), dict)
        self.assertEqual(explain.explain_json("x = ("), "null")


class RaisedTests(SimpleTestCase):
    def raised(self, source):
        return [step["line"] for step in tracer.run(source)["steps"] if step.get("raised")]

    def test_a_caught_stop_iteration_is_marked(self):
        source = "it = iter([])\nx = 1\ntry:\n    x = next(it)\nexcept StopIteration:\n    pass\ny = 2\n"
        self.assertEqual(self.raised(source), [5])
        self.assertEqual([s["raised"] for s in tracer.run(source)["steps"] if "raised" in s], ["StopIteration"])

    def test_an_error_from_a_call_is_marked_in_the_caller_too(self):
        source = "def f():\n    raise ValueError\ntry:\n    x = f()\nexcept ValueError:\n    pass\ny = 2\n"
        self.assertEqual(self.raised(source), [2, 5])

    def test_ordinary_runs_have_no_marks(self):
        self.assertEqual(self.raised("def f(n):\n    return n\nfor i in range(3):\n    f(i)\nx = [f(n) for n in 'ab']\n"), [])
