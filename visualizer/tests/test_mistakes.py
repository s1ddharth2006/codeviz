import sys
import time

from django.conf import settings
from django.test import SimpleTestCase

sys.path.insert(0, str(settings.BASE_DIR / "static" / "py"))

import mistakes  # noqa: E402

# A program, what somebody with a mix-up would say it prints, and what they're told.
MIX_UPS = [
    ("for i in range(3):\n    print(i)\n", "0\n1\n2\n3", "range(3) also gave 3", "It stops at 2."),
    ("n = 3\nfor i in range(n):\n    print(i)\n", "1\n2\n3", "range(n) counted from 1 to n", "It starts from 0, and stops just before n."),
    ("for i in range(4):\n    print(i)\n", "1\n2\n3", "range(4) started from 1", "It starts from 0."),
    ("n = 3\nwhile n > 0:\n    print(n)\n    n -= 1\n", "3\n2\n1\n0", "n > 0 were true when both sides are equal", "It's false then."),
    ("total = 0\nfor n in [1, 2, 3]:\n    total += n\nprint(total)\n", "1\n3\n6", "line 4 were inside the loop", "It isn't indented"),
    ("total = 0\nfor n in [1, 2, 3]:\n    total += n\n    print(total)\n", "6", "line 4 came after the loop", "It's indented"),
    ("print(7 // 2)\n", "3.5", "7 // 2 kept its decimals", "// rounds down"),
    ("print(7 // 2)\n", "4", "7 // 2 went to the nearest", "// always rounds down"),
    ("print(4 / 2)\n", "2", "4 / 2 gave a whole number", "/ always gives a decimal"),
    ("print(7 % 3)\n", "2", "7 % 3 gave how many times it fits", "% gives what's left over"),
    ("print(2 ** 3)\n", "6", "2 ** 3 meant times", "** means to the power of"),
    ("print(2 + 3 * 4)\n", "20", "2 + 3 * 4 went from left to right", "* goes before +."),
    ("nums = [5, 6, 7, 8]\nprint(nums[1:3])\n", "[6, 7, 8]", "nums[1:3] also took index 3", "A slice stops"),
    ("nums = [5, 6, 7]\nprint(nums[1])\n", "5", "the first index were 1", "It's 0, so nums[1] is item number 2."),
    ("a = [1]\nb = a\nb.append(2)\nprint(a)\n", "[1]", "b = a made a copy", "Both names lead to the same thing"),
    ("a = [1]\nb = a[:]\nb.append(2)\nprint(a)\n", "[1, 2]", "b were the same list as a", "a[:] makes a new one"),
    ("g = [[0] * 2] * 2\ng[0][0] = 5\nprint(g)\n", "[[5, 0], [0, 0]]", "each row were a list of its own", "repeats the same row"),
    ("def add(x):\n    x.append(9)\n\nn = [1]\nadd(n)\nprint(n)\n", "[1]", "add() got a copy of n", "It gets the same one"),
    ("x = 1\n\ndef change():\n    x = 5\n\nchange()\nprint(x)\n", "5", "change() changed the x outside it", "It makes a x of its own"),
    ("def add(n, to=[]):\n    to.append(n)\n    return to\n\nprint(add(1))\nprint(add(2))\n", "[1]\n[2]", "to were new on every call", "A default is made once"),
    ("n = 5\nif n > 3:\n    print('a')\nelif n > 1:\n    print('b')\n", "a\nb", "the elif on line 4 were checked every time", "It's skipped"),
    ("n = 5\nif n > 3:\n    print('a')\nif n > 1:\n    print('b')\n", "a", "the if on line 4 were skipped", "Each if is checked"),
    ("def first(nums):\n    for n in nums:\n        if n > 1:\n            return n\n\nprint(first([1, 2, 3]))\n", "3", "first() went on after return", "return leaves"),
    ("for i in [1, 2, 3]:\n    if i == 2:\n        break\n    print(i)\n", "1\n3", "break only skipped one turn", "It ends the whole loop"),
    ("for i in [1, 2, 3]:\n    if i == 2:\n        continue\n    print(i)\n", "1", "continue ended the loop", "It only skips"),
    ("def count(n):\n    if n == 0:\n        return\n    count(n - 1)\n    print(n)\n\ncount(3)\n", "3\n2\n1", "line 5 ran before the call on line 4", "It waits until"),
    ("a, b = 1, 2\na, b = b, a\nprint(a, b)\n", "2 2", "line 2 set its values one after the other", "The whole right side"),
    ("n = [3, 1]\nprint(n.sort())\n", "[1, 3]", "n.sort() gave back n", "gives back None"),
    ("s = 'hi'\ns.upper()\nprint(s)\n", "HI", "s.upper() changed s", "Text never changes"),
    ("n = [3, 1]\nsorted(n)\nprint(n)\n", "[1, 3]", "sorted(n) changed n", "It gives back a new list"),
    ("n = [1, 2, 3]\nn.pop()\nprint(n)\n", "[2, 3]", "n.pop() took the first item", "It takes the last one"),
    ("n = [1, 2, 1]\nn.remove(1)\nprint(n)\n", "[2]", "n.remove(1) took out every 1", "It only takes out the first"),
    ("n = [1]\nn.append([2, 3])\nprint(n)\n", "[1, 2, 3]", "added its items one by one", "a single item"),
    ("d = {'a': 1, 'b': 2}\nfor x in d:\n    print(x)\n", "1\n2", "a loop over d gave its values", "gives its keys"),
    ("for i, c in enumerate('ab'):\n    print(i, c)\n", "1 a\n2 b", "enumerate('ab') started from 1", "It starts from 0"),
    ("print(len({1, 1, 2}))\n", "3", "a set kept repeats", "only one of each"),
    ("print(int(3.7))\n", "4", "int(3.7) went to the nearest", "cuts off"),
    ("print(round(2.5))\n", "3", "round(2.5) took a half up", "nearest even"),
    ("x = 5\nif x == 1 or 2:\n    print('yes')\nelse:\n    print('no')\n", "no", "x == 1 or 2 compared x with each", "2 on its own always counts as true"),
    ("for i in range(3):\n    print(i, end=' ')\n", "0\n1\n2", "every print on line 2 ended its line", "end=' ' keeps"),
    ("n = [1, 2]\nprint(*n)\n", "[1, 2]", "line 2 printed the whole list", "no brackets"),
    ("print('3' + '4')\n", "7", "were a number", "In quotes it's text"),
]


class MistakesTests(SimpleTestCase):
    def test_common_mix_ups_are_recognised(self):
        for source, answer, belief, truth in MIX_UPS:
            with self.subTest(belief):
                found = mistakes.find(source, answer)
                self.assertIsNotNone(found)
                self.assertIn(belief, found["belief"])
                self.assertIn(truth, found["truth"])
                self.assertIsNone(found["as_far_as"])

    def test_an_answer_that_nothing_explains(self):
        self.assertIsNone(mistakes.find("print(1)\n", "banana"))
        self.assertIsNone(mistakes.find("for i in range(3):\n    print(i)\n", "0\n1\n7"))

    def test_a_mix_up_can_explain_the_first_part(self):
        found = mistakes.find("for i in range(2):\n    print(i)\nprint('end')\n", "0\n1\n2\nfinish")
        self.assertEqual((found["belief"], found["as_far_as"]), ("range(2) also gave 2", 3))

    def test_the_same_mix_up_everywhere(self):
        source = "for i in range(2):\n    for j in range(2):\n        print(i, j)\n"
        self.assertIn("also gave 2", mistakes.find(source, "\n".join(f"{i} {j}" for i in range(3) for j in range(3)))["belief"])

    def test_a_change_that_never_ends_is_dropped(self):
        start = time.perf_counter()
        self.assertIsNone(mistakes.find("n = 0\nwhile n != 4:\n    n += 2\nprint(n)\n", "5"))
        self.assertLess(time.perf_counter() - start, 4)

    def test_answers_to_input_are_used(self):
        found = mistakes.find("n = int(input())\nfor i in range(n):\n    print(i)\n", "2\n0\n1\n2", ["2"])
        self.assertEqual(found["belief"], "range(n) also gave n")

    def test_what_is_typed_in_is_text(self):
        found = mistakes.find("n = input()\nprint(n * 2)\n", "4\n8", ["4"])
        self.assertEqual(found["belief"], "what's typed in were a number")
        found = mistakes.find("n = int(input())\nprint(n * 2)\n", "4\n44", ["4"])
        self.assertEqual(found["belief"], "int(input()) were still text")

    def test_nothing_breaks_the_page(self):
        self.assertEqual(mistakes.find_json("def f(:", "1"), "null")
        self.assertEqual(mistakes.find_json("raise ValueError\n", "1"), "null")
