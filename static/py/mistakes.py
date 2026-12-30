"""Explains a wrong prediction of what a program prints.

Each idea here is a way that Python is often misread, such as thinking that range(5)
gives 5 as well. It's written as a change to the program, and the changed program is
run. If that prints exactly what was predicted, the idea explains the prediction. So
an explanation is always checked, and never a guess at what somebody was thinking.

It's loaded into Pyodide by js/worker.js, next to tracer.py.
"""

import ast
import copy
import json
import math
import sys

import tracer

MOST_LINES = 60_000  # lines one changed program may run
MOST_SECONDS = 2.5  # for all of them
MOST_TRIES = 160
LONGEST = 34  # code that's quoted in a sentence

IN_PLACE = {"append", "extend", "insert", "remove", "sort", "reverse", "clear", "add", "update", "discard"}
NEW_TEXT = {"upper", "lower", "strip", "lstrip", "rstrip", "replace", "title", "capitalize", "swapcase"}
SIGNS = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.Div: "/", ast.FloorDiv: "//", ast.Mod: "%", ast.Pow: "**"}
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)


# --- Running a changed program ----------------------------------------------------------


class _TooLong(tracer.StopRun):
    pass


HELPERS = {
    "__copy_of__": copy.deepcopy,
    "__values_of__": lambda x: list(x.values()) if isinstance(x, dict) else x,
    "__half_up__": lambda x: math.floor(x + 0.5),
    "__as_number__": lambda x: int(x) if isinstance(x, str) and x.strip().lstrip("-").isdigit() else x,
}


def _printed(source, code, inputs, ended, seed, until):
    """What a program prints, or an exception if it fails, never ends or asks for more."""
    output, clock, lines = tracer._Output(), tracer._Clock(), 0
    now = clock.saved["monotonic"]

    def line(frame, event, arg):
        nonlocal lines
        if event == "line":
            lines += 1
            if lines > MOST_LINES or (not lines & 255 and now() > until):
                raise _TooLong("", "")
        return line

    def call(frame, event, arg):
        return line if frame.f_code.co_filename == tracer.FILENAME else None

    with tracer.stand_ins(source, tracer._Input(inputs, ended, output), output, clock, seed) as module:
        module.__dict__.update(HELPERS)
        saved = sys.gettrace()
        try:
            sys.settrace(call)
            exec(code, module.__dict__)
        except SystemExit:
            pass
        finally:
            sys.settrace(saved)
    return output.text()


def _tidy(text):
    """Lines without spaces at their ends, or blank ones at the bottom. js/check.js does the same."""
    lines = [line.rstrip() for line in text.replace("\r\n", "\n").split("\n")]
    while lines and not lines[-1]:
        lines.pop()
    return lines


# --- Changing a program --------------------------------------------------------------------


class _Swap(ast.NodeTransformer):
    def __init__(self, old, new):
        self.old, self.new = old, new

    def visit(self, node):
        return self.new if node is self.old else self.generic_visit(node)


class _Edit:
    """A copy of the program that an idea can change."""

    def __init__(self, tree):
        self.tree = copy.deepcopy(tree)
        self.nodes = list(ast.walk(self.tree))

    def swap(self, old, new):
        self.tree = _Swap(old, new).visit(self.tree)

    def place(self, statement):
        """The block a statement is in, and its place there."""
        for node in ast.walk(self.tree):
            for field in ("body", "orelse", "finalbody"):
                block = getattr(node, field, None)
                if isinstance(block, list) and any(s is statement for s in block):
                    return block, next(i for i, s in enumerate(block) if s is statement)
        raise ValueError("not in a block")


def _call(name, *args):
    return ast.Call(ast.Name(name, ast.Load()), list(args), [])


def _more(node, by=1):
    return ast.BinOp(node, ast.Add() if by > 0 else ast.Sub(), ast.Constant(abs(by)))


def _is_call(node, name, least=0, most=9):
    return (
        isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == name and not node.keywords
        and least <= len(node.args) <= most and not any(isinstance(a, ast.Starred) for a in node.args)
    )


def _method(node, names, least=0, most=9):
    return (
        isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in names
        and not node.keywords and least <= len(node.args) <= most
    )


def _whole(node):
    return node.value if isinstance(node, ast.Constant) and type(node.value) is int else None


# --- The ideas -----------------------------------------------------------------------------

# In this order: the first that fits is the one that's told. Each gets a node and says
# what somebody might believe about it, what's true instead, and how to change the
# program to make the belief true.
IDEAS = []
LOOSE = set()  # these change so much that they can hit on an answer by chance
PLAIN = {"range_gives_its_end", "range_starts_from_one", "comparing_equal_things", "dividing", "left_to_right"}  # and these can explain only a part of it


def idea(function):
    IDEAS.append(function)
    return function


def loose(function):
    LOOSE.add(function)
    return idea(function)


@idea
def range_gives_its_end(p, node):
    if _is_call(node, "range", 1, 3):
        n = 0 if len(node.args) == 1 else 1
        step = node.args[2] if len(node.args) == 3 else None
        by = -1 if isinstance(step, ast.UnaryOp) and isinstance(step.op, ast.USub) else 1
        end = _whole(node.args[n])

        def change(edit, node):
            node.args[n] = _more(node.args[n], by)

        stops = "It stops just before that." if end is None or step else f"It stops at {end - 1}."
        yield f"{p.text(node)} also gave {p.text(node.args[n])}", stops, change


@idea
def range_starts_from_one(p, node):
    if _is_call(node, "range", 1, 1):
        end, text = _whole(node.args[0]), p.text(node.args[0])

        def counts(edit, node):
            node.args[:] = [ast.Constant(1), _more(node.args[0])]

        def starts(edit, node):
            node.args[:] = [ast.Constant(1), node.args[0]]

        yield f"{p.text(node)} counted from 1 to {text}", f"It counts from 0 to {end - 1}." if end else f"It starts from 0, and stops just before {text}.", counts
        yield f"{p.text(node)} started from 1", "It starts from 0.", starts


@idea
def comparing_equal_things(p, node):
    if isinstance(node, ast.Compare) and len(node.ops) == 1:
        other = {ast.Lt: ast.LtE, ast.LtE: ast.Lt, ast.Gt: ast.GtE, ast.GtE: ast.Gt}.get(type(node.ops[0]))
        if other:
            strict = isinstance(node.ops[0], (ast.Lt, ast.Gt))

            def change(edit, node):
                node.ops[0] = other()

            yield f"{p.text(node)} were {'true' if strict else 'false'} when both sides are equal", f"It's {'false' if strict else 'true'} then.", change


@idea
def line_is_inside_the_loop(p, node):
    """Reading a line as inside a loop when it comes after, or the other way round."""
    if isinstance(node, (ast.For, ast.While)):
        block, at = p.place(node)
        after = block[at + 1] if at + 1 < len(block) else None
        if isinstance(after, (ast.Expr, ast.Return, ast.AugAssign)):

            def into(edit, node):
                block, at = edit.place(node)
                node.body.append(block.pop(at + 1))

            yield f"line {after.lineno} were inside the loop", "It isn't indented under it, so it runs once, after the loop.", into
        last = node.body[-1]
        if len(node.body) > 1 and isinstance(last, (ast.Expr, ast.Return)) and last.lineno != node.lineno:

            def out(edit, node):
                block, at = edit.place(node)
                block.insert(at + 1, node.body.pop())

            yield f"line {last.lineno} came after the loop", "It's indented under it, so it's part of every turn.", out


@idea
def dividing(p, node):
    if not isinstance(node, ast.BinOp):
        return

    def become(op):
        def change(edit, node):
            node.op = op()

        return change

    def nearest(edit, node):
        edit.swap(node, _call("__half_up__", ast.BinOp(node.left, ast.Div(), node.right)))

    text = p.text(node)
    if isinstance(node.op, ast.FloorDiv):
        yield f"{text} kept its decimals", "// rounds down to a whole number.", become(ast.Div)
        yield f"{text} went to the nearest whole number", "// always rounds down.", nearest
    elif isinstance(node.op, ast.Div):
        yield f"{text} gave a whole number", "/ always gives a decimal, so even 4 / 2 is 2.0.", become(ast.FloorDiv)
    elif isinstance(node.op, ast.Mod) and not isinstance(node.left, (ast.Constant, ast.JoinedStr)) or isinstance(node.op, ast.Mod) and _whole(node.left) is not None:
        yield f"{text} gave how many times it fits", "% gives what's left over.", become(ast.FloorDiv)
    elif isinstance(node.op, ast.Pow):
        yield f"{text} meant times", "** means to the power of.", become(ast.Mult)


@idea
def left_to_right(p, node):
    if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub)) and isinstance(node.right, ast.BinOp):
        first = node.right
        if isinstance(first.op, (ast.Mult, ast.Div, ast.FloorDiv, ast.Mod)) and not p.bracketed(first):

            def change(edit, node):
                last = node.right
                edit.swap(node, ast.BinOp(ast.BinOp(node.left, node.op, last.left), last.op, last.right))

            yield f"{p.text(node)} went from left to right", f"{SIGNS[type(first.op)]} goes before {SIGNS[type(node.op)]}.", change


@idea
def slices_and_indexes(p, node):
    if not isinstance(node, ast.Subscript):
        return
    part = node.slice
    if isinstance(part, ast.Slice) and part.upper and not isinstance(part.upper, ast.UnaryOp) and not part.step:

        def change(edit, node):
            node.slice.upper = _more(node.slice.upper)

        yield f"{p.text(node)} also took index {p.text(part.upper)}", "A slice stops just before its end.", change
    elif (_whole(part) or 0) >= 1 and isinstance(node.ctx, ast.Load):

        def from_one(edit, node):
            node.slice = ast.Constant(node.slice.value - 1)

        yield "the first index were 1", f"It's 0, so {p.text(node)} is item number {part.value + 1}.", from_one


@idea
def names_and_copies(p, node):
    if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
        name, value = node.targets[0].id, node.value
        if isinstance(value, ast.Name):

            def copied(edit, node):
                node.value = _call("__copy_of__", node.value)

            yield f"{name} = {value.id} made a copy", "Both names lead to the same thing, so a change to it shows under both.", copied
        whole = isinstance(value, ast.Subscript) and isinstance(value.slice, ast.Slice) and not (value.slice.lower or value.slice.upper or value.slice.step)
        source = value.value if whole else value.func.value if _method(value, {"copy"}, 0, 0) else value.args[0] if _is_call(value, "list", 1, 1) else None
        if isinstance(source, ast.Name):

            def shared(edit, node):
                node.value = ast.Name(source.id, ast.Load())

            yield f"{name} were the same list as {source.id}", f"{p.text(value)} makes a new one, so changing one leaves the other alone.", shared
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mult) and isinstance(node.left, ast.List) and len(node.left.elts) == 1:
        inner = node.left.elts[0]
        if isinstance(inner, (ast.List, ast.ListComp)) or (isinstance(inner, ast.BinOp) and isinstance(inner.left, ast.List)):

            def apart(edit, node):
                each = ast.comprehension(ast.Name("_", ast.Store()), _call("range", node.right), [], 0)
                edit.swap(node, ast.ListComp(node.left.elts[0], [each]))

            yield "each row were a list of its own", f"{p.text(node)} repeats the same row, so changing one changes them all.", apart
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in p.functions:
        for n, arg in enumerate(node.args):
            if isinstance(arg, ast.Name):

                def own(edit, node, n=n):
                    node.args[n] = _call("__copy_of__", node.args[n])

                yield f"{node.func.id}() got a copy of {arg.id}", "It gets the same one, so what it changes stays changed.", own


@idea
def names_inside_a_function(p, node):
    if isinstance(node, FUNCTIONS):
        given = {a.arg for a in ast.walk(node.args) if isinstance(a, ast.arg)}
        shared = {n for s in ast.walk(node) if isinstance(s, (ast.Global, ast.Nonlocal)) for n in s.names}
        stored = {n.id for n in ast.walk(node) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}
        for name in sorted((stored & p.main_names) - given - shared):

            def change(edit, node, name=name):
                node.body.insert(0, ast.Global([name]))

            yield f"{node.name}() changed the {name} outside it", f"It makes a {name} of its own, which only it can see.", change


@idea
def defaults_start_again(p, node):
    if isinstance(node, FUNCTIONS):
        names = [a.arg for a in [*node.args.posonlyargs, *node.args.args]][-len(node.args.defaults) :] if node.args.defaults else []
        for n, (name, value) in enumerate(zip(names, node.args.defaults)):
            if isinstance(value, (ast.List, ast.Dict, ast.Set)) or any(_is_call(value, kind, 0, 0) for kind in ("list", "dict", "set")):

                def change(edit, node, n=n, name=name):
                    fresh = ast.Assign([ast.Name(name, ast.Store())], node.args.defaults[n])
                    node.args.defaults[n] = ast.Constant(None)
                    node.body.insert(0, ast.If(ast.Compare(ast.Name(name, ast.Load()), [ast.Is()], [ast.Constant(None)]), [fresh], []))

                yield f"{name} were new on every call", "A default is made once, and every call shares it.", change


@idea
def one_if_or_many(p, node):
    if not isinstance(node, ast.If):
        return
    if len(node.orelse) == 1 and isinstance(node.orelse[0], ast.If) and p.starts(node.orelse[0], "elif"):

        def apart(edit, node):
            block, at = edit.place(node)
            block[at + 1 : at + 1], node.orelse = node.orelse, []

        yield f"the elif on line {node.orelse[0].lineno} were checked every time", "It's skipped once a condition above it is true.", apart
    if not p.starts(node, "elif"):
        block, at = p.place(node)
        after = block[at + 1] if at + 1 < len(block) else None
        if isinstance(after, ast.If) and not node.orelse:

            def joined(edit, node):
                block, at = edit.place(node)
                node.orelse = [block.pop(at + 1)]

            yield f"the if on line {after.lineno} were skipped once the one above it was true", "Each if is checked on its own.", joined


@idea
def leaving_early(p, node):
    if isinstance(node, FUNCTIONS) and not any(isinstance(n, (ast.Yield, ast.YieldFrom)) for n in ast.walk(node)):
        early = [r for s in node.body for r in ast.walk(s) if isinstance(r, ast.Return) and r is not node.body[-1]]
        if early:

            def change(edit, node):
                for back in [n for s in node.body for n in ast.walk(s) if isinstance(n, ast.Return)]:
                    value = back.value or ast.Constant(None)
                    edit.swap(back, ast.Assign([ast.Name("__answer__", ast.Store())], value))
                node.body.insert(0, ast.Assign([ast.Name("__answer__", ast.Store())], ast.Constant(None)))
                node.body.append(ast.Return(ast.Name("__answer__", ast.Load())))

            yield f"{node.name}() went on after return", "return leaves the function straight away.", change

    def become(kind):
        return lambda edit, node: edit.swap(node, kind())

    if isinstance(node, ast.Break):
        yield "break only skipped one turn", "It ends the whole loop.", become(ast.Continue)
    elif isinstance(node, ast.Continue):
        yield "continue ended the loop", "It only skips the rest of one turn.", become(ast.Break)
        yield "the lines after continue still ran", "It goes straight to the next turn.", become(ast.Pass)


@idea
def after_the_call(p, node):
    """In a recursive function, what comes after the call waits for all of it."""
    if isinstance(node, FUNCTIONS):
        for block in [getattr(n, f) for n in ast.walk(node) for f in ("body", "orelse") if isinstance(getattr(n, f, None), list)]:
            for one, two in zip(block, block[1:]):
                calls = [isinstance(s, ast.Expr) and isinstance(s.value, ast.Call) and getattr(s.value.func, "id", None) == node.name for s in (one, two)]
                if calls == [True, False] and isinstance(two, ast.Expr) or calls == [False, True] and isinstance(one, ast.Expr):
                    lines = one.lineno, two.lineno

                    def change(edit, node, lines=lines):
                        one = next(s for s in ast.walk(node) if isinstance(s, ast.Expr) and s.lineno == lines[0])
                        block, at = edit.place(one)
                        block[at], block[at + 1] = block[at + 1], block[at]

                    if calls[0]:
                        yield f"line {two.lineno} ran before the call on line {one.lineno}", "It waits until that call, and every call inside it, is over.", change
                    else:
                        yield f"line {one.lineno} waited for the call on line {two.lineno}", "It comes first, so it runs on the way in.", change


@idea
def one_after_the_other(p, node):
    if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Tuple) and isinstance(node.value, ast.Tuple):
        if len(node.targets[0].elts) == len(node.value.elts):

            def change(edit, node):
                block, at = edit.place(node)
                block[at : at + 1] = [ast.Assign([t], v) for t, v in zip(node.targets[0].elts, node.value.elts)]

            yield f"line {node.lineno} set its values one after the other", "The whole right side is worked out first.", change


@idea
def methods_and_what_they_give(p, node):
    if _method(node, IN_PLACE) and isinstance(node.func.value, ast.Name) and node not in p.alone:

        def back(edit, node):
            edit.swap(node, ast.Subscript(ast.Tuple([node, ast.Name(node.func.value.id, ast.Load())], ast.Load()), ast.Constant(1), ast.Load()))

        yield f"{p.text(node)} gave back {node.func.value.id}", f"It changes {node.func.value.id} itself, and gives back None.", back
    if node in p.alone and _method(node, NEW_TEXT) and isinstance(node.func.value, ast.Name):

        def kept(edit, node):
            edit.swap(next(s for s in edit.nodes if isinstance(s, ast.Expr) and s.value is node), ast.Assign([ast.Name(node.func.value.id, ast.Store())], node))

        yield f"{p.text(node)} changed {node.func.value.id}", "Text never changes. It gives back new text, and nothing keeps it here.", kept
    if node in p.alone and _is_call(node, "sorted", 1, 1) and isinstance(node.args[0], ast.Name):

        def in_order(edit, node):
            edit.swap(next(s for s in edit.nodes if isinstance(s, ast.Expr) and s.value is node), ast.Assign([ast.Name(node.args[0].id, ast.Store())], node))

        yield f"{p.text(node)} changed {node.args[0].id}", "It gives back a new list, and nothing keeps it here.", in_order


@idea
def which_end(p, node):
    def last(edit, node):
        node.func.attr, node.args[:] = "pop", []

    def first(edit, node):
        node.args[:] = [ast.Constant(0)]

    if _method(node, {"pop"}, 0, 0):
        yield f"{p.text(node)} took the first item", "It takes the last one.", first
    elif _method(node, {"popleft"}, 0, 0) or _method(node, {"pop"}, 1, 1) and _whole(node.args[0]) == 0:
        yield f"{p.text(node)} took the last item", "It takes the first one.", last
    elif node in p.alone and _method(node, {"remove"}, 1, 1):
        value = p.text(node.args[0])

        def at_index(edit, node):
            node.func.attr = "pop"

        def every(edit, node):
            keep = ast.comprehension(ast.Name("v", ast.Store()), node.func.value, [ast.Compare(ast.Name("v", ast.Load()), [ast.NotEq()], [node.args[0]])], 0)
            whole = ast.Subscript(copy.deepcopy(node.func.value), ast.Slice(None, None, None), ast.Store())
            edit.swap(next(s for s in edit.nodes if isinstance(s, ast.Expr) and s.value is node), ast.Assign([whole], ast.ListComp(ast.Name("v", ast.Load()), [keep])))

        yield f"{p.text(node)} took out every {value}", "It only takes out the first one it finds.", every
        yield f"{p.text(node)} took out the item at index {value}", f"It looks for the value {value}.", at_index
    elif _method(node, {"append"}, 1, 1) and isinstance(node.args[0], (ast.List, ast.Tuple, ast.Name)):

        def extend(edit, node):
            node.func.attr = "extend"

        yield f"{p.text(node)} added its items one by one", "It adds the whole thing as a single item.", extend
    elif _method(node, {"extend"}, 1, 1):

        def append(edit, node):
            node.func.attr = "append"

        yield f"{p.text(node)} added one item", "It adds each of the items inside.", append


@idea
def counting_and_looping(p, node):
    if isinstance(node, (ast.For, ast.comprehension)) and isinstance(node.iter, ast.Name):

        def values(edit, node):
            node.iter = _call("__values_of__", node.iter)

        yield f"a loop over {node.iter.id} gave its values", "Looping over a dictionary gives its keys.", values
    if _is_call(node, "enumerate", 1, 1):

        def from_one(edit, node):
            node.args.append(ast.Constant(1))

        yield f"{p.text(node)} started from 1", "It starts from 0.", from_one
    if isinstance(node, ast.Set) or _is_call(node, "set", 1, 1):

        def repeats(edit, node):
            edit.swap(node, ast.List(node.elts, ast.Load()) if isinstance(node, ast.Set) else _call("list", *node.args))

        yield "a set kept repeats", "It keeps only one of each.", repeats


@loose
def counting_from_zero(p, node):
    if _is_call(node, "len", 1, 1):

        def last_index(edit, node):
            edit.swap(node, _more(node, -1))

        yield f"{p.text(node)} gave the last index", "It counts the items, which is one more than that.", last_index


@idea
def rounding(p, node):
    if _is_call(node, "int", 1, 1):

        def nearest(edit, node):
            node.func.id = "__half_up__"

        yield f"{p.text(node)} went to the nearest whole number", "int() cuts off everything after the point.", nearest
    if _is_call(node, "round", 1, 1):

        def up(edit, node):
            node.func.id = "__half_up__"

        yield f"{p.text(node)} took a half up", "round() takes a half to the nearest even number.", up


@idea
def either_or(p, node):
    if isinstance(node, ast.BoolOp) and isinstance(node.op, ast.Or) and isinstance(node.values[0], ast.Compare) and len(node.values[0].ops) == 1:
        loose = [v for v in node.values[1:] if isinstance(v, ast.Constant) and v.value]
        if isinstance(node.values[0].ops[0], ast.Eq) and loose and len(loose) == len(node.values) - 1:

            def change(edit, node):
                node.values[1:] = [ast.Compare(copy.deepcopy(node.values[0].left), [ast.Eq()], [v]) for v in node.values[1:]]

            yield f"{p.text(node)} compared {p.text(node.values[0].left)} with each of them", f"{p.text(loose[0])} on its own always counts as true.", change


@idea
def printing(p, node):
    if not (isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "print"):
        return
    for key in node.keywords:
        if key.arg in ("end", "sep") and isinstance(key.value, ast.Constant):

            def without(edit, node, name=key.arg):
                node.keywords[:] = [k for k in node.keywords if k.arg != name]

            if key.arg == "end" and "\n" not in str(key.value.value):
                yield f"every print on line {node.lineno} ended its line", f"end={p.text(key.value)} keeps what comes next on the same line.", without
            elif key.arg == "sep":
                yield f"line {node.lineno} put a space between its values", f"sep={p.text(key.value)} puts that there instead.", without
    if any(isinstance(a, ast.Starred) for a in node.args):

        def whole(edit, node):
            node.args[:] = [a.value if isinstance(a, ast.Starred) else a for a in node.args]

        yield f"line {node.lineno} printed the whole list", "The * hands over its items one by one, so there are no brackets.", whole


@idea
def text_that_looks_like_a_number(p, node):
    if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.isdigit():

        def change(edit, node):
            node.value = int(node.value)

        yield f"{p.text(node)} were a number", "In quotes it's text, so + joins it and * repeats it.", change
    if _is_call(node, "input", 0, 1):

        def typed(edit, node):
            edit.swap(node, _call("__as_number__", node))

        yield "what's typed in were a number", "input() always gives text, so + joins it and * repeats it.", typed
    if _is_call(node, "int", 1, 1):

        def text(edit, node):
            edit.swap(node, _call("str", node.args[0]))

        yield f"{p.text(node)} were still text", "int() makes a number of it.", text


# --- Trying them -----------------------------------------------------------------------------


class _Program:
    """What the ideas ask about the program."""

    def __init__(self, source):
        self.source = source
        self.lines = source.replace("\r\n", "\n").replace("\r", "\n").split("\n")
        self.tree = ast.parse(source, tracer.FILENAME)
        self.nodes = list(ast.walk(self.tree))
        self.functions = {n.name for n in self.nodes if isinstance(n, FUNCTIONS)}
        inside = {id(n) for f in self.nodes if isinstance(f, (*FUNCTIONS, ast.Lambda, ast.ClassDef)) for n in ast.walk(f)}
        self.main_names = {n.id for n in self.nodes if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store) and id(n) not in inside}
        self.alone = {n.value for n in self.nodes if isinstance(n, ast.Expr)}  # calls whose answer isn't used
        self.place = _Edit.place.__get__(self)

    def text(self, node):
        text = " ".join((ast.get_source_segment(self.source, node) or ast.unparse(node)).split())
        return text if len(text) <= LONGEST else f"{text[: LONGEST - 1]}…"

    def bracketed(self, node):
        before = self.lines[node.lineno - 1].encode()[: node.col_offset].decode().rstrip()
        return before.endswith("(")

    def starts(self, node, word):
        return self.lines[node.lineno - 1].encode()[node.col_offset :].decode().startswith(word)

    def beliefs(self):
        """Every idea at every place it could apply, and then at all of its places at once."""
        for idea in IDEAS:
            by_change = {}
            for index, node in enumerate(self.nodes):
                for n, (belief, truth, change) in enumerate(idea(self, node)):
                    line = getattr(node, "lineno", None) or getattr(getattr(node, "iter", None), "lineno", None)
                    found = belief, truth, line, [(index, change)]
                    yield *found, idea in LOOSE, idea.__name__ in PLAIN
                    by_change.setdefault((n, type(node)), []).append(found)
            for same in by_change.values():
                if len(same) > 1:
                    belief, truth, line, _ = same[0]
                    yield belief, truth, line, [places[0] for *_, places in same], idea in LOOSE or not idea.__name__.startswith("range"), idea.__name__ in PLAIN

    def changed(self, places):
        edit = _Edit(self.tree)
        for index, change in places:
            change(edit, edit.nodes[index])
        tree = tracer._LetStopsThrough().visit(edit.tree)
        return compile(ast.fix_missing_locations(tree), tracer.FILENAME, "exec", dont_inherit=True)


def find(source, answer, inputs=(), ended=False, seed=None):
    """The mix-up that would explain `answer`, or None. `as_far_as` is the last line of
    the answer that it explains, if it doesn't explain all of it. `loose` means it may
    fit by chance, so anything simpler that explains the answer should come first."""
    program = _Program(source)
    now = tracer._Clock().saved["monotonic"]
    until = now() + MOST_SECONDS
    want = _tidy(answer)

    def printed(code):
        return _tidy(_printed(source, code, inputs, ended, seed, until))

    try:
        real = printed(program.changed([]))
    except (Exception, tracer.StopRun):
        real = None  # it stops with an error, and a belief may be that it doesn't
    first = next((i for i, line in enumerate(want) if real is None or i >= len(real) or line != real[i]), None)
    partly = by_chance = None
    for tries, (belief, truth, line, places, loose, plain) in enumerate(program.beliefs()):
        if tries >= MOST_TRIES or now() > until:
            break
        try:
            lines = printed(program.changed(places))
        except (Exception, tracer.StopRun):  # a change can break a program in any way at all
            continue
        if lines == real:
            continue
        found = {"belief": belief, "truth": truth, "line": line, "as_far_as": None, "loose": loose}
        if lines == want and not loose:
            return found
        if lines == want:
            by_chance = by_chance or found
        if partly is None and plain and first is not None and len(want) > 1 and lines[: first + 1] == want[: first + 1]:
            partly = {**found, "as_far_as": first + 1}
    return by_chance or partly


def find_json(source, answer, inputs="[]", ended=False, seed=None):
    try:
        return json.dumps(find(source, answer, json.loads(inputs), ended, seed))
    except Exception:  # no explanation is better than a broken page
        return "null"
