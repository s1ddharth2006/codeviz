"""Programs that once broke the app, or left something broken for the next one."""

import builtins
import json
import math
import sys
import time

from django.conf import settings
from django.test import SimpleTestCase

sys.path.insert(0, str(settings.BASE_DIR / "static" / "py"))

import complexity  # noqa: E402
import tracer  # noqa: E402


def names(result):
    return result["steps"][-1]["stack"][0]["locals"]


class OneProgramAfterAnotherTests(SimpleTestCase):
    """Every program runs in the same Python, so none may change it for the next."""

    def after(self, first, then):
        tracer.run(first)
        result = tracer.run(then)
        self.assertIsNone(result["error"])
        return result["stdout"]

    def test_builtins_are_put_back(self):
        self.assertEqual(self.after("import builtins\nbuiltins.print = None\nbuiltins.extra = 1\n", "print('hello')"), "hello\n")
        self.assertFalse(hasattr(builtins, "extra"))
        self.assertEqual(self.after("import builtins\nbuiltins.len = None\nx = [1]\n", "print(len([1, 2]))"), "2\n")

    def test_modules_and_settings_are_put_back(self):
        limit, path = sys.getrecursionlimit(), sys.path[:]
        self.assertEqual(self.after("import math\nmath.pi = 3\n", "import math\nprint(math.pi)"), f"{math.pi}\n")
        self.after("import sys\nsys.setrecursionlimit(60)\nsys.path.clear()\n", "print(1)")
        self.assertEqual((sys.getrecursionlimit(), sys.path), (limit, path))
        self.after("import json\njson.dumps = None\n", "print(1)")
        self.assertEqual(json.loads(tracer.run_json("x = 1"))["error"], None)

    def test_forgotten_modules_come_back(self):
        self.assertEqual(self.after("import sys\nsys.modules.clear()\n", "import math\nprint(math.floor(2.5))"), "2\n")


class StrangeObjectTests(SimpleTestCase):
    def test_an_error_that_cannot_describe_itself(self):
        result = tracer.run("class E(Exception):\n    def __str__(self):\n        raise ValueError\nraise E()\n")
        self.assertEqual(result["error"]["title"], "E")

    def test_recording_a_value_prints_nothing(self):
        source = "class E(Exception):\n    def __repr__(self):\n        print('noise')\n        return 'E'\ne = E(1)\npair = [e]\nprint('end')\n"
        result = tracer.run(source)
        self.assertEqual(result["stdout"], "end\n")
        self.assertEqual(names(result)["e"]["repr"], "E(1)")

    def test_an_object_that_lies_about_its_class(self):
        result = tracer.run("class C:\n    @property\n    def __class__(self):\n        raise KeyError\nc = C()\nd = [c]\nprint('fine')\n")
        self.assertIsNone(result["error"])
        self.assertEqual(result["stdout"], "fine\n")


class StopIterationTests(SimpleTestCase):
    def test_one_on_its_way_out_is_not_a_return(self):
        result = tracer.run("def f():\n    return next(iter([]))\ntry:\n    f()\nexcept StopIteration:\n    x = 1\n")
        self.assertEqual([s["event"] for s in result["steps"] if s["stack"][-1]["func"] == "f"], ["line"])

    def test_a_loop_that_ends_a_function_still_returns(self):
        source = "class R:\n    def __iter__(self):\n        return self\n    def __next__(self):\n        raise StopIteration\ndef g():\n    for i in R():\n        pass\ng()\n"
        result = tracer.run(source)
        self.assertEqual([s["event"] for s in result["steps"] if s["stack"][-1]["func"] == "g"], ["line", "return"])


class DeepProgramTests(SimpleTestCase):
    def test_a_program_that_catches_running_out_of_depth(self):
        result = tracer.run("def f(n):\n    return f(n + 1)\ntry:\n    f(0)\nexcept RecursionError:\n    print('caught')\n")
        self.assertEqual(result["error"]["kind"], "limit")
        self.assertEqual(result["steps"][-1]["out"], len("caught\n"))

    def test_a_lower_limit_when_the_browser_needs_one(self):
        limit = sys.getrecursionlimit()
        result = tracer.run("class A:\n    def __repr__(self):\n        return repr(self)\nprint(A())\n", deepest=250)
        self.assertTrue(result["error"]["title"].startswith("RecursionError"))
        self.assertIn("web page", result["error"]["explain"])
        self.assertEqual(sys.getrecursionlimit(), limit)

    def test_a_program_cannot_lift_that_limit(self):
        real = sys.setrecursionlimit
        result = tracer.run("import sys\nsys.setrecursionlimit(10**6)\ndef f(n):\n    return f(n + 1)\nf(0)\n", deepest=250)
        self.assertLess(len(result["steps"]), 300)
        self.assertIs(sys.setrecursionlimit, real)


class GuessTests(SimpleTestCase):
    def test_lists_inside_lists_do_not_take_for_ever(self):
        start = time.perf_counter()
        self.assertEqual(complexity.guess("x = " + "[" * 60 + "]" * 60)["time"], "O(1)")
        self.assertLess(time.perf_counter() - start, 1)

    def test_a_function_whose_condition_calls_itself(self):
        source = "def f(a, b):\n    if b > 5:\n        return 1\n    elif b == f(b, a):\n        return 2\n    return 3\nf(1, 2)\n"
        self.assertIn("time", complexity.guess(source))

    def test_nothing_it_cannot_follow_stops_the_program(self):
        self.assertEqual(complexity.guess_json("x = ("), "null")
        self.assertEqual(complexity.guess_json("x = " + "+".join(["1"] * 3000)), "null")
