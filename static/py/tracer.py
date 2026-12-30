"""Runs a program and records a snapshot of its state at every step.

This file is loaded into Pyodide by js/worker.js. It uses only the standard
library, so the same code is tested with ordinary Python in visualizer/tests.

A snapshot is taken when a line is about to run, when a function returns or
yields, and when an exception is first raised. Values are copied into plain
data, so later changes can't alter earlier steps.

How values are written:
    5, None                         ints and None, as they are
    {"type": "str", "repr": "'a'"}  any other simple value
    {"ref": "o1"}                   something stored in the snapshot's heap

A step has `raised` if an exception cut short the line its frame was on before,
even one that was caught. It's "StopIteration" for those, which aren't shown, and
true for any other.
"""

import ast
import builtins
import contextlib
import dis
import inspect
import io
import json
import math  # noqa: F401 (so that _Undo knows it before a program can change it)
import os
import random
import sys
import time
import types
from collections import deque

# A copy of its own, so a program that changes what `len` does can't change it here.
__builtins__ = dict(vars(builtins))

FILENAME = "<user>"

MAX_STEPS = 2000
MAX_SECONDS = 7  # The page stops the worker at 10 seconds; finish before that.
EXTRA_SECONDS = 2  # How long to let a program finish once MAX_STEPS are recorded
MAX_ITEMS = 120  # Items recorded from one collection
MAX_VALUES = 1500  # Values recorded in one snapshot
MAX_DEPTH = 100  # How far to follow references: also the longest linked list
MAX_FRAMES = 40  # Stack frames recorded in one snapshot
MAX_REPR = 80
MAX_OUTPUT = 20_000
SAFE_INT = 2**53  # Larger whole numbers lose digits in JavaScript


class StopRun(BaseException):
    """Ends the user's program early. Not an Exception, so `except Exception`
    in their code doesn't catch it. _LetStopsThrough deals with bare `except:`."""


class _LetStopsThrough(ast.NodeTransformer):
    """Makes `except:` and `except BaseException:` pass StopRun on. Without this,
    a loop that retries on any error could never be stopped."""

    def visit_ExceptHandler(self, node):
        self.generic_visit(node)
        if node.type is None or "BaseException" in _names(node.type):
            check = ast.Expr(ast.Call(ast.Name("__pass_on_stops__", ast.Load()), [], []))
            for part in ast.walk(check):
                ast.copy_location(part, node)
                part.end_lineno, part.end_col_offset = node.lineno, node.col_offset
            node.body.insert(0, check)
        return node


def _pass_on_stops():
    if isinstance(sys.exception(), StopRun):
        raise sys.exception()


# --- Reading the source --------------------------------------------------------


def _path(node):
    """Turn `nums`, `self.items` or `grid[r]` into a name for the thing indexed."""
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name):
        return f"{node.value.id}.{node.attr}"
    if isinstance(node, ast.Subscript) and not isinstance(node.slice, ast.Slice):
        inner = _path(node.value)
        return inner and f"{inner}[]"
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
        if node.func.attr == "get" and node.args:  # graph.get(node, [])
            inner = _path(node.func.value)
            return inner and f"{inner}[]"
    return None


HEAP_CALLS = ("heappush", "heappop", "heapify", "heappushpop", "heapreplace")


def _index_names(node):
    """Names that point at a position: `i`, `mid + 1`, `1 + i`, `left:right`."""
    if isinstance(node, ast.Name):
        return [node.id]
    if isinstance(node, ast.Slice):
        return [n for part in (node.lower, node.upper) if part for n in _index_names(part)]
    if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Add, ast.Sub)):
        if isinstance(node.right, ast.Constant):
            return _index_names(node.left)
        if isinstance(node.left, ast.Constant) and isinstance(node.op, ast.Add):
            return _index_names(node.right)
    return []


def _names(node):
    return [n.id for n in ast.walk(node) if isinstance(n, ast.Name)]


def _is_halving(node):
    return any(
        isinstance(n, ast.BinOp)
        and isinstance(n.op, (ast.FloorDiv, ast.RShift))
        and isinstance(n.right, ast.Constant)
        for n in ast.walk(node)
    )


class _Reader(ast.NodeVisitor):
    """Finds which variables index into which collections, and what each line uses."""

    def __init__(self):
        self.scope = []
        self.pointers = {}  # scope -> collection path -> index names
        self.members = {}  # scope -> collection path -> [loop variable, its place in the item]
        self.heaps = {}  # scope -> paths of lists given to heapq
        self.assigned = {}  # scope -> [(name, value expression)]
        self.subscripts = {}  # line -> subscript expressions
        self.names = {}  # line -> names read on it
        self.comprehensions = {}  # line -> the first line of the comprehension on it

    def read(self, tree):
        self.visit(tree)
        self._add_bounds()
        return self

    def _name(self):
        """The scope's name as Python writes it in co_qualname."""
        scope = self.scope[:-1] if self.scope[-1:] == ["<locals>"] else self.scope
        return ".".join(scope) or "<module>"

    def _add(self, path, names):
        found = self.pointers.setdefault(self._name(), {}).setdefault(path, [])
        found.extend(n for n in names if n not in found)

    def _add_bounds(self):
        """`left` and `right` in a binary search never index the list themselves.
        Find them through the midpoint that does: `mid = (left + right) // 2`."""
        for scope, paths in self.pointers.items():
            for names in paths.values():
                for target, value in self.assigned.get(scope, []):
                    if target in names and _is_halving(value):
                        names.extend(n for n in _names(value) if n not in names)

    def visit_FunctionDef(self, node):
        for child in [*node.decorator_list, *node.args.defaults]:
            self.visit(child)
        self.scope += [node.name, "<locals>"]
        for child in node.body:
            self.visit(child)
        del self.scope[-2:]

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_ClassDef(self, node):
        self.scope.append(node.name)
        for child in node.body:
            self.visit(child)
        self.scope.pop()

    def visit_AnnAssign(self, node):
        if node.value:
            self.visit(node.value)
        self.visit(node.target)

    def visit_Assign(self, node):
        for target in node.targets:
            if isinstance(target, ast.Name):
                self.assigned.setdefault(self._name(), []).append((target.id, node.value))
        self.generic_visit(node)

    def visit_For(self, node):
        """`for i, x in enumerate(nums)` and `for i in range(len(nums))`."""
        call, target = node.iter, node.target
        self._add_members(call, target)
        if isinstance(call, ast.Call) and isinstance(call.func, ast.Name) and call.args:
            if call.func.id == "enumerate" and isinstance(target, ast.Tuple):
                path = _path(call.args[0])
                # Counting from anywhere but 0 gives a number, not a position.
                from_zero = len(call.args) == 1 and not call.keywords
                if path and from_zero and isinstance(target.elts[0], ast.Name):
                    self._add(path, [target.elts[0].id])
            elif call.func.id == "range" and isinstance(target, ast.Name):
                for arg in call.args:
                    if (
                        isinstance(arg, ast.Call)
                        and isinstance(arg.func, ast.Name)
                        and arg.func.id == "len"
                        and arg.args
                        and (path := _path(arg.args[0]))
                    ):
                        self._add(path, [target.id])
        self.generic_visit(node)

    def _add_members(self, source, target):
        """`for nb in graph[node]` and `for nb, cost in graph[node].items()`."""
        while isinstance(source, ast.Call):
            func = source.func
            if isinstance(func, ast.Name) and func.id in ("sorted", "reversed", "list", "set") and source.args:
                source = source.args[0]
            elif isinstance(func, ast.Attribute) and func.attr in ("items", "keys"):
                source = func.value
            else:
                break
        path = _path(source)
        if not path:
            return
        whole = isinstance(target, ast.Name)
        found = self.members.setdefault(self._name(), {}).setdefault(path, [])
        for place, item in enumerate([target] if whole else getattr(target, "elts", [])):
            if isinstance(item, ast.Name):
                found.append([item.id, None if whole else place])

    def visit_Call(self, node):
        name = node.func.attr if isinstance(node.func, ast.Attribute) else getattr(node.func, "id", "")
        if node.args and name.removesuffix("_max") in HEAP_CALLS:
            path = _path(node.args[0])
            if path:
                self.heaps.setdefault(self._name(), []).append(path)
        elif node.args and name == "get" and isinstance(node.func, ast.Attribute):
            path = _path(node.func.value)
            if path:
                self._add(path, _index_names(node.args[0]))
        self.generic_visit(node)

    def visit_Subscript(self, node):
        path = _path(node.value)
        if path and isinstance(node.slice, ast.Tuple) and len(node.slice.elts) == 2:
            row, column = node.slice.elts  # NumPy's grid[r, c]
            self._add(path, _index_names(row))
            self._add(f"{path}[]", _index_names(column))
        elif path:
            self._add(path, _index_names(node.slice))
        self.subscripts.setdefault(node.lineno, []).append(node)
        self.generic_visit(node)

    def visit_ListComp(self, node):
        for line in range(node.lineno, node.end_lineno + 1):
            self.comprehensions.setdefault(line, node.lineno)
        self.generic_visit(node)

    visit_SetComp = visit_DictComp = visit_ListComp

    def visit_Name(self, node):
        if isinstance(node.ctx, ast.Load):
            self.names.setdefault(node.lineno, []).append(node.id)


# --- Looking things up without running any of the user's code ------------------


class _Unknown(Exception):
    pass


def _attributes(obj):
    """An object's own attributes, without triggering properties."""
    found = {}
    for cls in reversed(type(obj).__mro__):
        slots = cls.__dict__.get("__slots__", ())
        for name in (slots,) if isinstance(slots, str) else slots:
            member = cls.__dict__.get(name)
            if isinstance(member, types.MemberDescriptorType):
                try:
                    found[name] = member.__get__(obj)
                except AttributeError:
                    pass
    own = getattr(obj, "__dict__", None)
    if type(own) is dict:
        found.update(own)
    return found


def _lookup(node, env):
    """Work out the value of a simple expression. Raises _Unknown for anything
    that could call the user's own methods."""
    if isinstance(node, ast.Constant):
        return node.value
    if isinstance(node, ast.Name):
        if node.id in env:
            return _plain(env[node.id])
    elif isinstance(node, ast.Attribute):
        attributes = _attributes(_lookup(node.value, env))
        if node.attr in attributes:
            return attributes[node.attr]
    elif isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        value = _lookup(node.operand, env)
        if type(value) is int:
            return -value
    elif isinstance(node, ast.BinOp):
        left, right = _lookup(node.left, env), _lookup(node.right, env)
        if type(left) is int and type(right) is int and abs(left) + abs(right) < SAFE_INT:
            if isinstance(node.op, ast.Add):
                return left + right
            if isinstance(node.op, ast.Sub):
                return left - right
            if isinstance(node.op, ast.FloorDiv) and right:
                return left // right
            if isinstance(node.op, ast.Mod) and right:
                return left % right
    elif isinstance(node, ast.Call):
        if isinstance(node.func, ast.Name) and node.func.id == "len" and len(node.args) == 1:
            value = _lookup(node.args[0], env)
            if type(value) in (list, tuple, dict, str, set, deque):
                return len(value)
    elif isinstance(node, ast.Subscript) and not isinstance(node.slice, ast.Slice):
        container, key = _lookup(node.value, env), _lookup(node.slice, env)
        if type(container) in (list, tuple, deque) and type(key) is int:
            if -len(container) <= key < len(container):
                return container[key]
        elif type(container) is dict and type(key) in (int, str):
            if key in container:
                return container[key]
    raise _Unknown


# --- Taking snapshots ------------------------------------------------------------


def _short(text, limit=MAX_REPR):
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _is_array(obj):
    """A NumPy array we can draw: a row or a grid of simple values."""
    kind = type(obj)
    return (
        kind.__module__ == "numpy"
        and kind.__name__ == "ndarray"
        and obj.ndim in (1, 2)
        and obj.dtype.kind in "biufcUS"
    )


def _plain(obj):
    """NumPy's own numbers, such as int64, as ordinary ones."""
    if type(obj).__module__ == "numpy" and getattr(obj, "ndim", None) == 0:
        return obj.item()
    return obj


def _is(obj, kinds):
    """isinstance() goes by what an object says its class is, which can be the
    visitor's own code. This goes by what it is."""
    return issubclass(type(obj), kinds)


def _is_user_object(obj):
    return type(obj).__module__ == "__main__" and not _is(obj, (type, BaseException))


class _Recorder:
    def __init__(self, reader, output):
        self.reader = reader
        self.output = output
        self.steps = []
        self.ids = {}
        # Keeps everything seen alive, so Python can't reuse an id for a new object.
        self.kept = []
        self.last = {}
        self.frames = {}

    def ref(self, obj):
        key = id(obj)
        if key not in self.ids:
            self.ids[key] = f"o{len(self.ids) + 1}"
            self.kept.append(obj)
        return self.ids[key]

    def value(self, v):
        """Describe a value, queueing it for the heap if it has parts."""
        self.budget -= 1
        v = _plain(v)
        kind = type(v)
        if v is None:
            return None
        try:
            return self.described(v, kind)
        except Exception:  # an object can lie about its class, or fail when asked
            return {"type": "object", "repr": f"<{kind.__name__}>"}

    def described(self, v, kind):
        if kind is int:
            if -SAFE_INT < v < SAFE_INT:
                return v
            try:
                return {"type": "int", "repr": _short(repr(v))}
            except ValueError:  # Python refuses to print enormous numbers
                return {"type": "int", "repr": "a very large number"}
        if kind in (str, bytes):
            return {"type": kind.__name__, "repr": _short(repr(v[: MAX_REPR + 1]))}
        if (
            _is(v, (list, tuple, dict, set, frozenset, deque))
            or _is_user_object(v)
            or _is_array(v)
        ):
            ref = self.ref(v)
            if ref not in self.queued:
                self.queued.add(ref)
                self.queue.append((ref, v, self.depth + 1))
            return {"ref": ref}
        if _is(v, (types.FunctionType, types.MethodType, types.BuiltinFunctionType)):
            return {"type": "function", "repr": f"{v.__name__}()"}
        if _is(v, type):
            return {"type": "class", "repr": f"class {v.__name__}"}
        if _is(v, types.GeneratorType):
            return {"type": "generator", "repr": f"generator {v.__name__}()"}
        if _is(v, types.CoroutineType):
            return {"type": "coroutine", "repr": f"coroutine {v.__name__}()"}
        if kind.__module__.startswith("pandas") and hasattr(v, "shape"):
            size = " x ".join(str(n) for n in v.shape)  # printing one at every step is slow
            return {"type": kind.__name__, "repr": f"{kind.__name__} {size}"}
        # Never the visitor's own __repr__, which is code that would run at the wrong time.
        own = _is(v, BaseException) and kind.__module__ == "__main__"
        text = BaseException.__repr__(v) if own else repr(v)
        return {"type": kind.__name__, "repr": _short(" ".join(text.split()))}

    def contents(self, ref, obj):
        """The heap entry for one object."""
        room = max(0, min(MAX_ITEMS, self.budget)) if self.depth < MAX_DEPTH else 0
        if _is(obj, dict):
            size = dict.__len__(obj)
            pairs = [p for p, _ in zip(dict.items(obj), range(room))]
            entry = {
                "type": "dict",
                "items": [[self.value(k), self.value(v)] for k, v in pairs],
            }
        elif _is(obj, (list, tuple, deque, set, frozenset)):
            base = next(
                b for b in (list, tuple, deque, set, frozenset) if _is(obj, b)
            )
            size = base.__len__(obj)
            entry = {
                "type": base.__name__,
                "items": [self.value(v) for v, _ in zip(base.__iter__(obj), range(room))],
            }
        elif _is_array(obj):
            size = len(obj)
            if obj.ndim == 1:
                entry = {"type": "array", "items": [self.value(v) for v in obj[:room].tolist()]}
            else:
                # A grid's rows aren't objects in their own right, so name them here.
                entry = {"type": "array", "items": []}
                for i in range(size):
                    if self.budget <= 0 or i >= MAX_ITEMS:
                        break
                    row = [self.value(v) for v in obj[i, :MAX_ITEMS].tolist()]
                    self.rows[f"{ref}.{i}"] = {"type": "array", "items": row}
                    entry["items"].append({"ref": f"{ref}.{i}"})
        else:
            attributes = _attributes(obj)
            size = len(attributes)
            entry = {
                "type": "object",
                "class": type(obj).__name__,
                "attrs": {
                    str(k): self.value(v)
                    for (k, v), _ in zip(attributes.items(), range(room))
                },
            }
        shown = len(entry.get("items", entry.get("attrs", ())))
        if shown < size:
            entry["more"] = size - shown
        return entry

    def heap(self):
        heap = {}
        while self.queue:
            ref, obj, self.depth = self.queue.popleft()
            self.rows = {}
            entries = {ref: self.contents(ref, obj), **self.rows}
            for name, entry in entries.items():
                # Reuse the earlier copy when nothing changed. Saves memory, and
                # lets compact() spot what changed by identity.
                if self.last.get(name) == entry:
                    entry = self.last[name]
                heap[name] = self.last[name] = entry
        return heap

    def frame_id(self, frame):
        return self.frames.setdefault(frame, len(self.frames) + 1)

    def snapshot(self, frame, event, arg):
        """One step. Describing a value can run some of the visitor's code, such as
        the __repr__ of something inside it, so nothing is printed meanwhile."""
        self.output.muted = True
        try:
            return self.step(frame, event, arg)
        finally:
            self.output.muted = False

    def step(self, frame, event, arg):
        self.budget = MAX_VALUES
        self.queue, self.queued, self.depth = deque(), set(), 0

        chain = []
        current = frame
        while current is not None:
            if current.f_code.co_filename == FILENAME and not _is_hidden(current.f_code):
                chain.append(current)
            current = current.f_back
        chain.reverse()
        hidden = max(0, len(chain) - MAX_FRAMES)
        if hidden:  # keep the main program and the most recent calls
            chain = [chain[0], *chain[hidden + 1 :]]

        stack = []
        for f in chain:
            is_module = f.f_code.co_name == "<module>"
            stack.append(
                {
                    "id": self.frame_id(f),
                    "func": f.f_code.co_name,
                    "scope": f.f_code.co_qualname,
                    "line": f.f_lineno,
                    "locals": {
                        name: self.value(v)
                        for name, v in list(f.f_locals.items())
                        if not _is_clutter(name, v, is_module)
                    },
                }
            )

        step = {"line": frame.f_lineno, "event": event, "stack": stack}
        if hidden:
            step["hidden"] = hidden
        if event in ("return", "yield"):
            step["value"] = self.value(arg)
        elif event == "exception":
            step["error"] = _short(_describe(arg[1]), 300)
        step["active"] = self.active(frame) if event != "return" else {"cells": [], "objs": []}
        step["heap"] = self.heap()
        step["out"] = self.output.units
        return step

    def active(self, frame):
        """What the current line reads: list positions, dict keys and objects."""
        env = {**frame.f_globals, **frame.f_locals}
        cells, objs = [], []
        for node in self.reader.subscripts.get(frame.f_lineno, []):
            try:
                container = _lookup(node.value, env)
                if id(container) not in self.ids:
                    continue
                ref, where = self.ref(container), node.slice
                if _is_array(container) and container.ndim == 2:
                    if not isinstance(where, ast.Tuple) or len(where.elts) != 2:
                        continue
                    row = _lookup(where.elts[0], env)
                    if type(row) is not int or not -len(container) <= row < len(container):
                        continue
                    ref, where = f"{ref}.{row % len(container)}", where.elts[1]
                    container = container[row]
                for index in self._positions(container, where, env):
                    if [ref, index] not in cells:
                        cells.append([ref, index])
            except _Unknown:
                pass
        for name in self.reader.names.get(frame.f_lineno, []):
            value = env.get(name)
            if _is_user_object(value) and id(value) in self.ids:
                ref = self.ref(value)
                if ref not in objs:
                    objs.append(ref)
        return {"cells": cells, "objs": objs}

    def _positions(self, container, node, env):
        if isinstance(node, ast.Slice):
            if not (type(container) in (list, tuple) or _is_array(container)) or node.step:
                return []
            low = _lookup(node.lower, env) if node.lower else 0
            high = _lookup(node.upper, env) if node.upper else len(container)
            if type(low) is not int or type(high) is not int:
                return []
            return list(range(*slice(low, high).indices(len(container))))[:MAX_ITEMS]
        key = _lookup(node, env)
        if (type(container) in (list, tuple, deque) or _is_array(container)) and type(key) is int:
            if -len(container) <= key < len(container):
                return [key % len(container)]
        elif type(container) is dict and type(key) in (int, str) and key in container:
            return [list(container).index(key)]
        return []


def _is_hidden(code):
    """Code that would only add noise: class bodies, generator expressions, and
    the helper functions Python makes for annotations and type parameters."""
    if code.co_name == "<module>":
        return False
    return (
        not code.co_flags & inspect.CO_OPTIMIZED
        or code.co_name in ("<genexpr>", "__annotate__")
        or code.co_name.startswith("<generic parameters")
    )


def _is_clutter(name, value, is_module):
    if name.startswith("__") or name.startswith("."):
        return True
    return is_module and _is(
        value,
        (types.FunctionType, types.BuiltinFunctionType, type, types.ModuleType),
    )


def _is_at(frame, kind):
    """Whether a frame is on an instruction whose name starts with `kind`."""
    return dis.opname[frame.f_code.co_code[frame.f_lasti]].startswith(kind)


def _is_yield(frame):
    if not frame.f_code.co_flags & (inspect.CO_GENERATOR | inspect.CO_COROUTINE):
        return False
    return _is_at(frame, "YIELD_VALUE")


class _Output(io.TextIOBase):
    """Collects printed text, up to a limit."""

    def __init__(self):
        self.parts = []
        self.units = 0  # Length as JavaScript counts it, for slicing on the page
        self.full = False
        self.muted = False

    def writable(self):
        return True

    def write(self, text):
        if not self.full and not self.muted:
            kept = text
            if self.units + len(text) > MAX_OUTPUT:
                kept = text[: MAX_OUTPUT - self.units] + "\n[Output cut here: too long]\n"
                self.full = True
            self.parts.append(kept)
            self.units += len(kept.encode("utf-16-le", "surrogatepass")) // 2
        return len(text)

    def text(self):
        return "".join(self.parts)


# --- Errors in plain words -------------------------------------------------------


def _describe(exc):
    try:
        message = str(exc)
    except Exception:
        message = ""
    name = type(exc).__name__
    return f"{name}: {message}" if message else name


WINDOWED = ("tkinter", "_tkinter", "turtle", "pygame", "curses", "_curses")


def _explain(exc):
    """One or two plain sentences about what the error usually means."""
    message = _describe(exc)
    if isinstance(exc, IndentationError):
        return "The spaces at the start of this line don't match the lines around it."
    if isinstance(exc, SyntaxError):
        return "Python couldn't read this line. Look for a missing colon, bracket or quote here or on the line above."
    if isinstance(exc, UnboundLocalError):
        return f"“{exc.name}” is used before it has a value inside this function."
    if isinstance(exc, NameError):
        return f"Nothing called “{exc.name}” exists yet. Check the spelling, or set it before this line."
    if isinstance(exc, IndexError):
        return "This position is outside the list. The last position is always one less than the length."
    if isinstance(exc, KeyError):
        return "The dictionary doesn't have this key. Check with “in” first, or use .get()."
    if isinstance(exc, AttributeError):
        if "'NoneType'" in message:
            return f"This line reads .{exc.name} from None. Check for None before you get here."
        return f"This value has no “{exc.name}”. Check the spelling and what type of value it is."
    if isinstance(exc, ZeroDivisionError):
        return "This line divides by zero. Check the value under the division first."
    if isinstance(exc, RecursionError):
        return "The function kept calling itself. Check that the stopping case is reached."
    if isinstance(exc, ModuleNotFoundError):
        if (exc.name or "").split(".")[0] in WINDOWED:
            return f"“{exc.name}” needs a window or terminal of its own, which a web page can't give it."
        return f"“{exc.name}” isn't available here. Python's standard library is, and so are packages such as NumPy and pandas."
    if "can't start new thread" in message:
        return "Threads don't work in a browser. Call the function directly to watch what it does."
    if "XMLHttpRequest" in message or "TLS not supported" in message or "gaierror" in type(exc).__name__:
        return "Programs here can't use the internet. That stops shared code from sending anything out."
    if "does not support processes" in message:
        return "A program in a browser can't start other programs."
    if isinstance(exc, TypeError):
        if "'NoneType'" in message:
            return "One of the values on this line is None. A function without a return gives back None."
        return "A value on this line is the wrong type for what's being done with it, or a call has the wrong number of arguments."
    if isinstance(exc, ValueError):
        return "The type is right but the value isn't one this operation accepts."
    if isinstance(exc, AssertionError):
        return "The condition after “assert” was false."
    return ""


def _error(exc, line):
    return {
        "kind": "syntax" if isinstance(exc, SyntaxError) and line == exc.lineno else "exception",
        "title": _short(_describe(exc), 300),
        "explain": _explain(exc),
        "line": line,
    }


def _user_line(exc):
    line = None
    tb = exc.__traceback__
    while tb:
        if tb.tb_frame.f_code.co_filename == FILENAME:
            line = tb.tb_lineno
        tb = tb.tb_next
    return line


# --- Standing in for the parts of a computer a web page doesn't have -------------


class _Input(io.TextIOBase):
    """Answers input() and sys.stdin from lines the visitor has typed so far.

    When they run out, the program stops and the page asks for another. Then it
    runs again from the start with one more line, so nothing has to wait.
    """

    def __init__(self, lines, ended, output):
        self.lines = deque(lines)
        self.ended = ended
        self.output = output
        self.wanted = None

    def readable(self):
        return True

    def take(self, prompt="", stream=True):
        if self.lines:
            line = self.lines.popleft()
            self.output.write(line + "\n")  # as a terminal shows what you type
            return line
        if self.ended:
            return None
        self.wanted = {"prompt": prompt, "stream": stream}
        raise StopRun("Waiting for input", "")

    def readline(self, size=-1):
        line = self.take()
        return "" if line is None else line + "\n"

    def read(self, size=-1):
        return "".join(iter(self.readline, ""))

    def input(self, prompt="", /):
        text = str(prompt)
        self.output.write(text)
        line = self.take(text, stream=False)
        if line is None:
            raise EOFError("EOF when reading a line")
        return line


class _Clock:
    """Makes sleep() instant. The time module's clocks jump ahead to match, so a
    program that times itself still sees the wait."""

    SCALE = {
        "time": 1, "monotonic": 1, "perf_counter": 1,
        "time_ns": 10**9, "monotonic_ns": 10**9, "perf_counter_ns": 10**9,
    }

    def __init__(self):
        self.ahead = 0
        self.saved = {name: getattr(time, name) for name in ["sleep", *self.SCALE]}

    def sleep(self, seconds):
        if seconds < 0:
            raise ValueError("sleep length must be non-negative")
        self.ahead += seconds

    def install(self):
        time.sleep = self.sleep
        for name, scale in self.SCALE.items():
            setattr(time, name, self._clock(self.saved[name], scale))

    def _clock(self, real, scale):
        if scale == 1:
            return lambda: real() + self.ahead
        return lambda: real() + int(self.ahead * scale)

    def restore(self):
        for name, function in self.saved.items():
            setattr(time, name, function)


def _install_asyncio():
    """Give asyncio an ordinary event loop with no network. The browser's own
    can't be run to completion from here. Returns a function that undoes it."""
    import asyncio

    class Selector:
        def select(self, timeout):
            if timeout is None:
                raise RuntimeError("Every task is waiting for another, so nothing can continue")
            time.sleep(max(0, timeout))
            return []

    class Loop(asyncio.BaseEventLoop):
        def __init__(self):
            super().__init__()
            self._selector = Selector()

        def _process_events(self, events):
            pass

        def _write_to_self(self):
            pass

    current = []

    def run(main, *, debug=None, loop_factory=None):
        with asyncio.Runner(debug=debug, loop_factory=loop_factory or Loop) as runner:
            return runner.run(main)

    def get_event_loop():
        running = asyncio._get_running_loop()
        if running is None and (not current or current[0].is_closed()):
            current[:] = [Loop()]
        return running or current[0]

    replacements = {"run": run, "new_event_loop": Loop, "get_event_loop": get_event_loop}
    saved = {name: getattr(asyncio, name) for name in replacements}
    outer = asyncio._get_running_loop()
    asyncio._set_running_loop(None)
    for name, function in replacements.items():
        setattr(asyncio, name, function)

    def restore():
        for name, function in saved.items():
            setattr(asyncio, name, function)
        asyncio._set_running_loop(outer)

    return restore


class _Undo:
    """Puts back what a program changed in Python itself. All programs run in the same
    one, so after `builtins.print = None` nothing would ever print again."""

    MODULES = (
        "builtins", "sys", "math", "random", "time", "json", "os", "re", "copy", "string", "operator", "itertools",
        "functools", "collections", "heapq", "bisect", "datetime", "statistics",
    )
    # These have a place of their own, or belong to Python.
    SKIP = {"stdout", "stderr", "stdin", "modules", "path", "last_exc", "last_type", "last_value", "last_traceback"}

    def __init__(self):
        self.modules = {name: module for name, module in sys.modules.items() if name != "__main__"}
        self.parts = {name: dict(vars(self.modules[name])) for name in self.MODULES if name in self.modules}
        self.path, self.limit, self.folder = sys.path[:], sys.getrecursionlimit(), os.getcwd()

    def undo(self):
        for name, module in self.modules.items():
            if sys.modules.get(name) is not module:
                sys.modules[name] = module
        for name, before in self.parts.items():
            now = vars(self.modules[name])
            for key, value in before.items():
                public = name == "builtins" or not key.startswith("_")
                if public and key not in self.SKIP and now.get(key, now) is not value:
                    now[key] = value
        for key in vars(builtins).keys() - self.parts["builtins"].keys():
            del vars(builtins)[key]
        sys.path[:] = self.path
        sys.setrecursionlimit(self.limit)
        with contextlib.suppress(OSError):  # the folder may be gone
            os.chdir(self.folder)


def _seed(seed):
    """Make random numbers repeat, so a program run again after input matches."""
    random.seed(seed)
    if "numpy" in sys.modules:
        sys.modules["numpy"].random.seed(seed % 2**32)


# --- Running -----------------------------------------------------------------------


@contextlib.contextmanager
def stand_ins(source, typed, output, clock, seed=None):
    """Put our input, output, clock and event loop in place, and take them away
    again after. Gives the module to run the program in."""
    changes = _Undo()
    module = types.ModuleType("__main__")
    module.__dict__["__builtins__"] = {
        **vars(builtins), "input": typed.input, "__pass_on_stops__": _pass_on_stops,
    }
    saved = sys.stdout, sys.stderr, sys.stdin, sys.modules.get("__main__")
    restore_asyncio = _install_asyncio() if "asyncio" in source else None
    if seed is not None:
        _seed(seed)
    clock.install()
    sys.stdout = sys.stderr = output
    sys.stdin = typed
    sys.modules["__main__"] = module
    try:
        yield module
    finally:
        clock.restore()
        if restore_asyncio:
            restore_asyncio()
        sys.stdout, sys.stderr, sys.stdin = saved[:3]
        if saved[3] is not None:
            sys.modules["__main__"] = saved[3]
        changes.undo()


def run(source, inputs=(), ended=False, seed=None, deepest=None):
    """Run `source` and return its steps, printed output and any error.

    `inputs` are the lines typed so far, and `ended` means there are no more. If
    the program wants another, the result's `needs` says what it asked. `deepest` is
    a lower limit for calls inside calls, for a browser that ran out of room.
    """
    result = {"steps": [], "stdout": "", "pointers": {}, "error": None, "needs": None, "skipped": 0}
    try:
        tree = ast.parse(source, FILENAME)
        reader = _Reader().read(tree)
        code = compile(_LetStopsThrough().visit(tree), FILENAME, "exec", dont_inherit=True)
    except SyntaxError as exc:
        result["error"] = _error(exc, exc.lineno)
        result["error"]["title"] = f"{type(exc).__name__}: {exc.msg}"
        return result
    except (ValueError, RecursionError, MemoryError) as exc:
        result["error"] = _error(exc, None)
        return result

    output = _Output()
    typed = _Input(inputs, ended, output)
    clock = _Clock()
    recorder = _Recorder(reader, output)
    steps = recorder.steps
    now = clock.saved["monotonic"]  # the real one, whatever the program sleeps
    deadline = now() + MAX_SECONDS
    raising = set()  # frames an exception is passing through
    unfinished = {}  # frames whose latest line an exception cut short -> what `raised` will say
    last_exception = None
    last_line = {}  # frame -> line it was on
    skipped = 0  # steps run but not recorded, once there are MAX_STEPS
    crash = None  # the latest exception while skipping, with its snapshot

    def trace(frame, event, arg):
        nonlocal last_exception, skipped, deadline, crash
        if frame.f_code.co_filename != FILENAME or _is_hidden(frame.f_code):
            return None
        if event == "call":
            return trace
        if event == "exception":
            unfinished[frame] = "StopIteration" if isinstance(arg[1], StopIteration) else True
            # Loops use StopIteration to finish normally, so it isn't news.
            if isinstance(arg[1], (StopIteration, StopAsyncIteration, GeneratorExit)):
                return trace
            raising.add(frame)
            # Skip our own stops, and the caller hearing about the same exception.
            if isinstance(arg[1], StopRun) or arg[1] is last_exception:
                return trace
            last_exception = arg[1]
        elif event == "return":
            # While an exception passes through, frames "return" None. Skip those.
            if frame in raising:
                raising.discard(frame)
                if arg is None:
                    unfinished.pop(frame, None)
                    return trace
            if arg is None and unfinished.get(frame) == "StopIteration" and not _is_at(frame, "RETURN"):
                unfinished.pop(frame)  # one that's on its way out, and not the end of a loop
                return trace
            if _is_yield(frame):
                event = "await" if frame.f_code.co_flags & inspect.CO_COROUTINE else "yield"
        elif event == "line":
            raising.discard(frame)
            # Python reports a line again each time round a comprehension. It's
            # one line to the reader, so it's one step.
            line, before = frame.f_lineno, last_line.get(frame)
            last_line[frame] = line
            group = reader.comprehensions.get(line)
            repeat = group is not None and reader.comprehensions.get(before) == group
            if repeat and now() <= deadline:
                return trace
        else:
            return trace

        finished = event == "return" and frame.f_code.co_name == "<module>"
        if len(steps) >= MAX_STEPS and not finished:
            if not skipped:
                deadline = min(deadline, now() + EXTRA_SECONDS)
            skipped += 1
            if now() > deadline:
                raise StopRun(
                    f"Still running after {MAX_STEPS + skipped:,} steps",
                    f"The first {MAX_STEPS:,} are shown. If you didn't expect this many, "
                    "look for a loop whose condition never becomes false.",
                )
            if event == "exception":
                crash = arg[1], recorder.snapshot(frame, event, arg)
            return trace
        if now() > deadline:
            raise StopRun(
                f"Stopped after {MAX_SECONDS} seconds",
                "The program was still running. Try it with a smaller input.",
            )
        step = recorder.snapshot(frame, event, arg)
        if frame in unfinished:
            step["raised"] = unfinished.pop(frame)
        if skipped:
            step["skipped"] = skipped
        steps.append(step)
        return trace

    with stand_ins(source, typed, output, clock, seed) as module:
        saved = sys.gettrace()
        if deepest:
            set_limit = sys.setrecursionlimit
            set_limit(deepest)
            sys.setrecursionlimit = lambda limit: set_limit(min(limit, deepest))  # stand_ins puts both back
        try:
            sys.settrace(trace)
            exec(code, module.__dict__)
            if sys.gettrace() is not trace and steps:
                # Python stops telling us about steps once there's no room left to
                # record one, even if the program catches that error and carries on.
                steps[-1] = {**steps[-1], "out": output.units}
                result["error"] = {
                    "kind": "limit", "title": f"Only the first {len(steps):,} steps could be recorded", "line": steps[-1]["line"],
                    "explain": "Python stops reporting them if a program calls itself too deeply, or turns tracing off. "
                    "It still ran to the end, and all its output is shown.",
                }
        except StopRun as stop:
            title, explain = stop.args
            line = steps[-1]["line"] if steps else None
            if not typed.wanted:
                result["error"] = {"kind": "limit", "title": title, "explain": explain, "line": line}
        except SystemExit:
            pass
        except BaseException as exc:
            sys.settrace(None)
            result["error"] = _error(exc, _user_line(exc))
            if deepest and isinstance(exc, RecursionError):
                result["error"]["explain"] = "It called itself more times than a web page can follow. Check that the stopping case is reached."
            if crash and crash[0] is exc:
                steps.append({**crash[1], "skipped": skipped})
        finally:
            sys.settrace(saved)
            recorder.frames.clear()

    result["steps"] = steps
    result["stdout"] = output.text()
    result["pointers"] = reader.pointers
    result["members"] = reader.members
    result["heaps"] = reader.heaps
    result["needs"] = typed.wanted
    result["skipped"] = skipped
    return result


def compact(result):
    """Drop heap entries that match the step before. js/trace.js puts them back."""
    steps, previous = [], {}
    for step in result["steps"]:
        heap = step["heap"]
        changed = {ref: e for ref, e in heap.items() if previous.get(ref) is not e}
        previous = {**previous, **heap}
        steps.append({**step, "heap": changed})
    return {**result, "steps": steps}


def run_json(source, inputs="[]", ended=False, seed=None, deepest=None):
    result = run(source, json.loads(inputs), ended, seed, deepest)
    return json.dumps(compact(result), separators=(",", ":"))
