import importlib.util
import json
import textwrap
import time
from unittest import TestCase

from django.conf import settings

spec = importlib.util.spec_from_file_location("tracer", settings.BASE_DIR / "static/py/tracer.py")
tracer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tracer)
tracer.EXTRA_SECONDS = 0.3  # endless programs needn't take long here


def run(source, *args, **options):
    return tracer.run(textwrap.dedent(source).strip() + "\n", *args, **options)


def values(result, name):
    """Every value a variable had in the innermost frame, without repeats in a row."""
    seen = []
    for step in result["steps"]:
        local = step["stack"][-1]["locals"]
        if name in local:
            value = local[name]
            if isinstance(value, dict) and "ref" in value:
                value = step["heap"][value["ref"]]["items"]
            if not seen or seen[-1] != value:
                seen.append(value)
    return seen


class SnapshotTests(TestCase):
    def test_steps_follow_the_lines_that_run(self):
        result = run("""
            x = 1
            if x > 5:
                x = 2
            y = x + 1
        """)
        self.assertIsNone(result["error"])
        self.assertEqual([s["line"] for s in result["steps"]], [1, 2, 4, 4])
        self.assertEqual(result["steps"][-1]["stack"][0]["locals"], {"x": 1, "y": 2})

    def test_earlier_steps_do_not_change_when_data_is_mutated(self):
        result = run("""
            nums = [3, 1, 2]
            nums[0] = 9
            nums.append(4)
            nums.sort()
        """)
        self.assertEqual(
            values(result, "nums"), [[3, 1, 2], [9, 1, 2], [9, 1, 2, 4], [1, 2, 4, 9]]
        )

    def test_the_same_object_keeps_its_id(self):
        step = run("""
            a = [1]
            b = a
            c = [1]
        """)["steps"][-1]
        local = step["stack"][0]["locals"]
        self.assertEqual(local["a"], local["b"])
        self.assertNotEqual(local["a"], local["c"])

    def test_ids_are_not_reused_after_an_object_is_dropped(self):
        result = run("""
            for n in range(20):
                x = [n]
        """)
        by_ref = {}
        for step in result["steps"]:
            for ref, entry in step["heap"].items():
                by_ref.setdefault(ref, set()).add(json.dumps(entry["items"]))
        self.assertEqual(len(by_ref), 20)
        self.assertTrue(all(len(seen) == 1 for seen in by_ref.values()))

    def test_calls_and_returns(self):
        result = run("""
            def fact(n):
                if n <= 1:
                    return 1
                return n * fact(n - 1)
            answer = fact(3)
        """)
        returns = [s for s in result["steps"] if s["event"] == "return"]
        self.assertEqual([s["value"] for s in returns], [1, 2, 6, None])
        deepest = max(result["steps"], key=lambda s: len(s["stack"]))
        self.assertEqual([f["func"] for f in deepest["stack"]], ["<module>"] + ["fact"] * 3)
        self.assertEqual(len({f["id"] for f in deepest["stack"]}), 4)

    def test_functions_and_imports_are_left_out_of_module_variables(self):
        result = run("""
            import math
            def f(): pass
            class A: pass
            r = math.sqrt(4)
        """)
        self.assertEqual(
            result["steps"][-1]["stack"][0]["locals"], {"r": {"type": "float", "repr": "2.0"}}
        )

    def test_objects_with_dict_slots_and_cycles(self):
        result = run("""
            class Node:
                def __init__(self, val):
                    self.val = val
                    self.next = None
            class Point:
                __slots__ = ("x", "y")
                def __init__(self): self.x = 1
            a = Node(1)
            a.next = a
            p = Point()
        """)
        step = result["steps"][-1]
        local = step["stack"][0]["locals"]
        node = step["heap"][local["a"]["ref"]]
        self.assertEqual(node, {"type": "object", "class": "Node", "attrs": {"val": 1, "next": local["a"]}})
        self.assertEqual(step["heap"][local["p"]["ref"]]["attrs"], {"x": 1})

    def test_user_code_is_never_run_while_recording(self):
        result = run("""
            class Noisy:
                def __init__(self): self.v = 1
                def __repr__(self): print("repr ran"); return "x"
                def __eq__(self, other): print("eq ran"); return True
                __hash__ = None
                @property
                def p(self): print("property ran")
            n = Noisy()
            items = [n, n]
        """)
        self.assertIsNone(result["error"])
        self.assertEqual(result["stdout"], "")

    def test_values_javascript_would_get_wrong(self):
        local = run("""
            big = 2 ** 60
            huge = 10 ** 10000
            whole = 1.0
            yes = True
            text = "a" * 500
        """)["steps"][-1]["stack"][0]["locals"]
        self.assertEqual(local["big"], {"type": "int", "repr": str(2**60)})
        self.assertEqual(local["huge"]["type"], "int")
        self.assertEqual(local["whole"], {"type": "float", "repr": "1.0"})
        self.assertEqual(local["yes"], {"type": "bool", "repr": "True"})
        self.assertLessEqual(len(local["text"]["repr"]), tracer.MAX_REPR)

    def test_generators_yield_and_dataclasses(self):
        result = run("""
            from dataclasses import dataclass
            @dataclass
            class P:
                x: int
                y: int = 2
            def count():
                yield 1
                yield 2
            total = sum(v for v in count())
            p = P(1)
        """)
        self.assertIsNone(result["error"])
        self.assertEqual([s["value"] for s in result["steps"] if s["event"] == "yield"], [1, 2])
        self.assertLessEqual({f["func"] for s in result["steps"] for f in s["stack"]}, {"<module>", "count"})
        self.assertEqual(result["steps"][-1]["stack"][0]["locals"]["total"], 3)


    def test_a_comprehension_is_one_step(self):
        result = run("""
            def double(n):
                return n * 2
            a = [n for n in range(50)]
            for _ in range(2):
                b = {
                    n: n
                    for n in range(9)
                }
            c = [double(n) for n in range(3)]
        """)
        lines = [s["line"] for s in result["steps"] if s["event"] == "line" and len(s["stack"]) == 1]
        # Python starts the longer one at its `for`, which is worked out first.
        self.assertEqual(lines, [1, 3, 4, 7, 4, 7, 4, 9])
        self.assertEqual([s["value"] for s in result["steps"] if s["event"] == "return"], [0, 2, 4, None])

    def test_an_endless_comprehension_still_stops(self):
        limit, tracer.MAX_SECONDS = tracer.MAX_SECONDS, 0.3
        try:
            result = run("import itertools\nx = [0 for n in itertools.count() if False]")
        finally:
            tracer.MAX_SECONDS = limit
        self.assertEqual(result["error"]["kind"], "limit")


class OutputTests(TestCase):
    def test_output_grows_step_by_step(self):
        result = run("""
            print("a")
            print("😀")
            print("b")
        """)
        self.assertEqual(result["stdout"], "a\n😀\nb\n")
        # The emoji counts as two, because JavaScript will do the slicing.
        self.assertEqual([s["out"] for s in result["steps"]], [0, 2, 5, 7])

    def test_long_output_is_cut(self):
        result = run("print('x' * 100_000)")
        self.assertLess(len(result["stdout"]), tracer.MAX_OUTPUT + 100)
        self.assertIn("cut here", result["stdout"])


class ErrorTests(TestCase):
    def test_syntax_error(self):
        result = run("""
            x = 1
            if x == 1
                print(x)
        """)
        self.assertEqual(result["steps"], [])
        self.assertEqual((result["error"]["kind"], result["error"]["line"]), ("syntax", 2))

    def test_the_last_step_is_where_it_went_wrong(self):
        result = run("""
            def get(nums, i):
                return nums[i]
            nums = [1, 2]
            get(nums, 5)
        """)
        self.assertEqual(result["error"]["line"], 2)
        self.assertIn("IndexError", result["error"]["title"])
        last = result["steps"][-1]
        self.assertEqual((last["event"], last["line"]), ("exception", 2))
        self.assertEqual(last["stack"][-1]["locals"]["i"], 5)

    def test_a_caught_exception_carries_on(self):
        result = run("""
            def risky():
                raise ValueError("no")
            try:
                risky()
            except ValueError:
                x = 1
        """)
        self.assertIsNone(result["error"])
        events = [s["event"] for s in result["steps"]]
        self.assertEqual(events.count("exception"), 1)
        self.assertEqual(result["steps"][-1]["stack"][0]["locals"]["x"], 1)

    def test_infinite_loop_stops_at_the_limit(self):
        result = run("while True:\n    pass")
        self.assertEqual(result["error"]["kind"], "limit")
        self.assertEqual(len(result["steps"]), tracer.MAX_STEPS)

    def test_except_exception_cannot_swallow_the_limit(self):
        result = run("""
            while True:
                try:
                    x = 1
                except Exception:
                    pass
        """)
        self.assertEqual(result["error"]["kind"], "limit")

    def test_endless_recursion(self):
        result = run("""
            def f(n):
                return f(n + 1)
            f(0)
        """)
        self.assertIn("RecursionError", result["error"]["title"])
        self.assertLessEqual(max(len(s["stack"]) for s in result["steps"]), tracer.MAX_FRAMES)
        self.assertTrue(result["steps"][-1]["hidden"])

    def test_every_common_error_is_explained(self):
        cases = {
            "print(nope)": "NameError",
            "def f():\n    print(x)\n    x = 1\nf()": "UnboundLocalError",
            "{}['a']": "KeyError",
            "None.next": "AttributeError",
            "(5).foo": "AttributeError",
            "1 / 0": "ZeroDivisionError",
            "1 + 'a'": "TypeError",
            "None + 1": "TypeError",
            "int('x')": "ValueError",
            "import numpy_not_here": "ModuleNotFoundError",
            "assert False": "AssertionError",
            "if True:\nx = 1": "IndentationError",
            "x = (": "SyntaxError",
        }
        for source, name in cases.items():
            with self.subTest(name=name):
                error = tracer.run(source)["error"]
                self.assertTrue(error["title"].startswith(name), error)
                self.assertTrue(error["explain"])
                self.assertTrue(error["line"])

    def test_a_bare_except_cannot_swallow_the_limit_either(self):
        for handler in ("except:", "except BaseException:"):
            with self.subTest(handler=handler):
                result = run(f"while True:\n    try: x = 1\n    {handler} pass")
                self.assertEqual(result["error"]["kind"], "limit")

    def test_a_bare_except_still_catches_ordinary_errors(self):
        result = run("try:\n    1 / 0\nexcept:\n    x = 'caught'\nprint(x)")
        self.assertEqual((result["error"], result["stdout"]), (None, "caught\n"))
        self.assertEqual([s["line"] for s in result["steps"]], [1, 2, 2, 3, 4, 5, 5])

    def test_exit(self):
        self.assertIsNone(run("import sys\nprint('a')\nsys.exit()")["error"])

    def test_the_real_environment_is_restored(self):
        import asyncio
        import sys

        def state():
            return sys.stdout, sys.stdin, sys.modules["__main__"], sys.gettrace(), time.sleep, time.time, asyncio.run

        before = state()
        run("import asyncio\n1 / 0")
        self.assertEqual(state(), before)


class PointerTests(TestCase):
    def pointers(self, source, scope="<module>"):
        return run(source)["pointers"].get(scope, {})

    def test_direct_and_offset_indexes(self):
        found = self.pointers("""
            nums = [1, 2, 3]
            i = j = 0
            nums[i], nums[j + 1] = nums[j + 1], nums[i]
        """)
        self.assertEqual(found, {"nums": ["i", "j"]})

    def test_binary_search_bounds_are_found_through_the_midpoint(self):
        found = self.pointers("""
            def search(nums, target):
                left, right = 0, len(nums) - 1
                while left <= right:
                    mid = (left + right) // 2
                    if nums[mid] == target: return mid
                    if nums[mid] < target: left = mid + 1
                    else: right = mid - 1
            search([1, 2], 2)
        """, "search")
        self.assertEqual(found, {"nums": ["mid", "left", "right"]})

    def test_enumerate_range_attributes_and_grids(self):
        found = self.pointers("""
            class S: pass
            s = S(); s.items = [1]
            nums, grid = [1], [[1]]
            for i, n in enumerate(nums): pass
            for k in range(len(nums)): pass
            r = c = p = 0
            s.items[p]
            grid[r][c]
        """)
        self.assertEqual(found, {"nums": ["i", "k"], "s.items": ["p"], "grid": ["r"], "grid[]": ["c"]})

    def test_enumerate_counting_from_one_is_not_an_index(self):
        for start in ("start=1", "1"):
            with self.subTest(start=start):
                found = self.pointers(f"nums = [5, 6]\nfor i, n in enumerate(nums, {start}): pass")
                self.assertNotIn("i", found.get("nums", []))

    def test_active_cells_are_worked_out_before_the_line_runs(self):
        result = run("""
            nums = [5, 6, 7]
            seen = {"a": 1, "b": 2}
            i = 0
            x = nums[len(nums) - 1 - i] + seen["b"]
            y = nums[-3]
            z = nums[9:]
        """)
        by_line = {s["line"]: s["active"]["cells"] for s in result["steps"] if s["event"] == "line"}
        self.assertEqual([c[1] for c in by_line[4]], [2, 1])
        self.assertEqual([c[1] for c in by_line[5]], [0])
        self.assertEqual(by_line[6], [])


class SizeTests(TestCase):
    def test_big_collections_are_shortened(self):
        result = run("nums = list(range(1000))\ndone = 1")
        entry = next(iter(result["steps"][-1]["heap"].values()))
        self.assertEqual((len(entry["items"]), entry["more"]), (tracer.MAX_ITEMS, 1000 - tracer.MAX_ITEMS))

    def test_deep_nesting_does_not_crash(self):
        result = run("x = []\nfor _ in range(500):\n    x = [x]")
        self.assertIsNone(result["error"])

    def test_compact_steps_can_be_rebuilt(self):
        full = run("""
            nums = [3, 1, 2]
            other = [0]
            for i in range(3):
                nums[i] += 1
        """)
        heap = {}
        for step, small in zip(full["steps"], tracer.compact(full)["steps"]):
            heap.update(small["heap"])
            for ref, entry in step["heap"].items():
                self.assertEqual(heap[ref], entry)

    def test_a_heavy_program_finishes_in_time_and_size(self):
        source = "grid = [[0] * 100 for _ in range(100)]\nn = 0\nwhile True:\n    grid[n % 100][n % 100] = n\n    n += 1"
        start = time.monotonic()
        text = tracer.run_json(source)
        self.assertLess(time.monotonic() - start, tracer.MAX_SECONDS + 2)
        self.assertLess(len(text), 5_000_000)


class LongProgramTests(TestCase):
    def test_a_long_program_still_finishes(self):
        result = run("""
            total = 0
            for n in range(5000):
                total += n
            print(total)
        """)
        self.assertIsNone(result["error"])
        self.assertEqual(result["stdout"], "12497500\n")
        last = result["steps"][-1]
        self.assertEqual(len(result["steps"]), tracer.MAX_STEPS + 1)
        self.assertEqual(last["skipped"], result["skipped"])
        self.assertEqual(last["stack"][0]["locals"]["total"], 12497500)

    def test_a_crash_after_the_limit_is_still_shown(self):
        result = run("""
            for n in range(3000, -1, -1):
                x = 10 / n
        """)
        self.assertIn("ZeroDivisionError", result["error"]["title"])
        last = result["steps"][-1]
        self.assertEqual((last["event"], last["line"], last["stack"][0]["locals"]["n"]), ("exception", 2, 0))


class InputTests(TestCase):
    source = """
        name = input("Name? ")
        age = int(input())
        print(name, age + 1)
    """

    def test_it_stops_and_says_what_it_wants(self):
        result = run(self.source)
        self.assertIsNone(result["error"])
        self.assertEqual(result["needs"], {"prompt": "Name? ", "stream": False})
        self.assertEqual((result["stdout"], result["steps"][-1]["line"]), ("Name? ", 1))

    def test_it_carries_on_with_an_answer(self):
        second = run(self.source, ["Ada"])
        self.assertEqual((second["needs"]["prompt"], second["stdout"]), ("", "Name? Ada\n"))
        done = run(self.source, ["Ada", "36"])
        self.assertIsNone(done["needs"])
        self.assertEqual(done["stdout"], "Name? Ada\n36\nAda 37\n")
        # The steps already watched must not change when it runs again.
        self.assertEqual(done["steps"][: len(second["steps"])], second["steps"])

    def test_a_retry_loop_with_a_bare_except_still_stops_to_ask(self):
        source = """
            while True:
                try:
                    n = int(input("Number: "))
                    break
                except:
                    print("Try again")
        """
        self.assertEqual(run(source, ["x"])["stdout"], "Number: x\nTry again\nNumber: ")
        self.assertIsNone(run(source, ["x", "4"])["needs"])

    def test_reading_everything_from_stdin(self):
        for source in ("import sys\nt = sum(int(line) for line in sys.stdin)\nprint(t)",
                       "import sys\nprint(sum(map(int, sys.stdin.read().split())))"):
            with self.subTest(source=source):
                self.assertTrue(run(source, ["1", "2"])["needs"]["stream"])
                self.assertEqual(run(source, ["1", "2"], ended=True)["stdout"], "1\n2\n3\n")

    def test_no_more_input(self):
        self.assertIn("EOFError", run("input()", [], ended=True)["error"]["title"])

    def test_random_numbers_repeat_between_runs_with_the_same_seed(self):
        source = "import random\nx = random.random()\ny = input()"
        self.assertEqual(run(source, seed=5)["steps"], run(source, ["a"], seed=5)["steps"][:3])


class BorrowedPartsTests(TestCase):
    def test_sleep_takes_no_time_but_clocks_move(self):
        start = time.monotonic()
        result = run("""
            import time
            from time import sleep
            before = time.time(), time.perf_counter_ns()
            sleep(60)
            time.sleep(0.5)
            print(round(time.time() - before[0], 1), (time.perf_counter_ns() - before[1]) // 10**8)
        """)
        self.assertLess(time.monotonic() - start, 5)
        self.assertEqual(result["stdout"], "60.5 605\n")

    def test_asyncio(self):
        result = run("""
            import asyncio
            async def work(name, wait):
                await asyncio.sleep(wait)
                print(name)
                return wait
            async def main():
                return await asyncio.gather(work("slow", 30), work("quick", 10))
            print(asyncio.run(main()))
            print(asyncio.new_event_loop().run_until_complete(work("again", 1)))
        """)
        self.assertIsNone(result["error"])
        self.assertEqual(result["stdout"], "quick\nslow\n[30, 10]\nagain\n1\n")
        self.assertIn("await", {s["event"] for s in result["steps"]})

    def test_asyncio_that_can_never_finish(self):
        result = run("""
            import asyncio
            async def main():
                await asyncio.Event().wait()
            asyncio.run(main())
        """)
        self.assertIn("nothing can continue", result["error"]["title"])

    def test_things_a_browser_cannot_do_are_explained(self):
        def explain(exc):
            return tracer._explain(exc)

        self.assertIn("Threads", explain(RuntimeError("can't start new thread")))
        self.assertIn("internet", explain(RuntimeError("TLS not supported in this environment")))
        self.assertIn("window", explain(ModuleNotFoundError("no", name="tkinter")))
