"""Runs a program on bigger and bigger inputs and counts the lines it runs.

complexity.py guesses from reading the code. This finds out by running it. It
swaps one value written in the main program, such as the list being sorted, for
a longer one of the same kind, and counts again.
"""

import ast
import json
import random

import tracer

MOST_LINES = 150_000  # in one run
MOST_SECONDS = 1.2  # for one run
MOST_IN_ALL = 5.0  # seconds for every run together. The page allows 10.
TRIES = 3  # inputs of each size. The one with the most lines counts.
SHORT = 20_000  # lines: a longer run is only tried once
FEW_POINTS = 9  # below this, try sizes in between as well

SIZES = {
    "list": (4, 6, 8, 11, 16, 23, 32, 45, 64, 91, 128, 181, 256, 362, 512, 724, 1024, 1448, 2048),
    "text": (4, 6, 8, 11, 16, 23, 32, 45, 64, 91, 128, 181, 256, 362, 512, 724, 1024, 1448, 2048),
    "length": (4, 6, 8, 11, 16, 23, 32, 45, 64, 91, 128, 181, 256, 362, 512, 724, 1024, 1448, 2048),
    "graph": (8, 11, 16, 23, 32, 45, 64, 91, 128, 181, 256, 362, 512, 724, 1024),
    "grid": (2, 3, 4, 6, 8, 11, 16, 23, 32, 45, 64, 91),
    "number": (2, 3, 4, 6, 8, 11, 16, 23, 32, 45, 64, 91, 128, 256, 512, 1024, 2048, 4096),
}
BRACKETS = {"(": ")", "[": "]", "{": "}"}


# --- What could grow ----------------------------------------------------------------


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _is_graph(value):
    """Whether every node's neighbours are nodes too: {"A": ["B"], "B": []}."""
    return len(value) >= 3 and all(isinstance(near, (list, set, tuple, dict)) for near in value.values()) and all(
        _neighbour(link, value) is not None for near in value.values() for link in near
    ) and any(value.values())


def _neighbour(link, graph):
    """The node a link goes to: "B", ("B", 4) or (4, "B")."""
    parts = link if isinstance(link, tuple) else (link,)
    return next((part for part in parts if isinstance(part, str) and part in graph or not isinstance(link, tuple) and part in graph), None)


def _kind(node):
    """What sort of input a piece of the program is, or None if it isn't one."""
    try:
        value = ast.literal_eval(node)
    except (ValueError, TypeError, SyntaxError, MemoryError, RecursionError):
        return None
    if isinstance(value, str):
        return "text" if len(value) >= 3 else None
    if isinstance(value, int) and not isinstance(value, bool):
        return "number" if value >= 2 else None
    if isinstance(value, dict):
        return "graph" if _is_graph(value) else None
    if isinstance(value, (list, tuple, set)) and len(value) >= 2:
        rows = [row for row in value if isinstance(row, list)] if isinstance(value, list) else []
        return "grid" if len(rows) == len(value) and all(rows) else "list"
    return None


def _length(node):
    """The number that says how long a list is, where the program builds one:
    the 10 in `[0] * 10` or `[i for i in range(1, 10)]`, and where it counts from."""
    if isinstance(node, (ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
        return _length(node.generators[0].iter)
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.args:
        if node.func.id in ("list", "tuple", "set", "sorted", "deque"):
            return _length(node.args[0])
        if node.func.id == "range" and len(node.args) < 3 and all(_whole(a) is not None for a in node.args):
            start = _whole(node.args[0]) if len(node.args) == 2 else 0
            return (node.args[-1], start) if _whole(node.args[-1]) - start >= 2 else None
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Mult):
        for many, what in ((node.right, node.left), (node.left, node.right)):
            if (_whole(many) or 0) >= 2 and (isinstance(what, ast.List) or isinstance(what, ast.Constant) and isinstance(what.value, str)):
                return many, 0
    return None


def _whole(node):
    try:
        value = ast.literal_eval(node)
    except (ValueError, TypeError):
        return None
    return value if type(value) is int else None


def _candidates(tree):
    """(node, name) for each value written in the main program, not in a function."""
    functions = {n.name: n for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
    found = []

    def look(node, name=None):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
            return
        kind = _kind(node) if isinstance(node, ast.expr) else None
        built = _length(node) if name and not kind else None
        if built:
            built[0].start = built[1]
            found.append((built[0], name, "length"))
            return
        # Text and numbers only count when they're named: given to one of the
        # program's own functions, or kept in a variable.
        if kind and (name or kind not in ("number", "text")):
            found.append((node, name, kind))
            return
        if isinstance(node, ast.Dict):
            return
        if isinstance(node, ast.Assign) and len(node.targets) == 1 and isinstance(node.targets[0], ast.Name):
            look(node.value, node.targets[0].id)
            return
        if isinstance(node, ast.Call):
            function = functions.get(node.func.id) if isinstance(node.func, ast.Name) else None
            names = [a.arg for a in function.args.posonlyargs + function.args.args] if function else []
            look(node.func)
            for i, argument in enumerate(node.args):
                look(argument, names[i] if i < len(names) else None)
            for keyword in node.keywords:
                look(keyword.value, keyword.arg if function else None)
            return
        for child in ast.iter_child_nodes(node):
            look(child)

    for statement in tree.body:
        look(statement)
    return found


def inputs(source):
    """The values that could be grown, the likeliest first."""
    try:
        found = _candidates(ast.parse(source))
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return []
    choices = []
    for index, (node, name, kind) in enumerate(found):
        value = ast.literal_eval(node)
        size = value - node.start if kind == "length" else value if kind == "number" else len(value)
        choices.append({"index": index, "name": name, "kind": kind, "line": node.lineno, "size": size})
    order = ("graph", "list", "length", "grid", "text", "number")
    return sorted(choices, key=lambda c: (order.index(c["kind"]), -c["size"] if c["kind"] != "number" else 0, c["index"]))


# --- Longer ones of the same kind ------------------------------------------------------


def _numbers(old, size, rng):
    """As many as asked for, keeping what the program may rely on: whether the
    numbers are in order, whether they repeat and whether any are below zero."""
    if any(isinstance(n, float) for n in old):
        new = [round(rng.uniform(min(old), max(old)), 3) for _ in range(size)]
    elif len(set(old)) < len(old):
        new = [rng.randint(min(old), max(old)) for _ in range(size)]
    else:
        low = -2 * size if min(old) < 0 else 1
        new = rng.sample(range(low, low + 4 * size), size)
    if list(old) == sorted(old):
        new.sort()
    elif list(old) == sorted(old, reverse=True):
        new.sort(reverse=True)
    return new


def _text(old, size, rng):
    letters = [c.lower() for c in old if c.isalnum()]
    if set(old) <= set("()[]{}"):
        half = [rng.choice([c for c in old if c in BRACKETS] or ["("]) for _ in range(size // 2)]
        return "".join(half) + "".join(BRACKETS[c] for c in reversed(half))
    pool = sorted(set(letters)) or ["a"]
    if len(letters) > 1 and letters == letters[::-1]:
        half = [rng.choice(pool) for _ in range(size // 2)]
        return "".join(half + half[::-1])
    return "".join(rng.choice(pool) for _ in range(size))


def _graph(old, size, rng):
    """The same graph with more nodes joined on. A link both ways stays both ways,
    and one with no way round in a circle still has none."""
    links = [(node, link) for node, near in old.items() for link in near]
    both = all(any(_neighbour(back, old) == a for back in old[_neighbour(link, old)]) for a, link in links)
    new = {node: (dict(near) if isinstance(near, dict) else list(near)) for node, near in old.items()}
    sample = links[0][1]
    weights = [w for near in old.values() if isinstance(near, dict) for w in near.values()] or [
        part for _, link in links if isinstance(link, tuple) for part in link if _is_number(part)
    ]
    each = max(1, round(len(links) / len(old) / (2 if both else 1)))

    def join(a, b, weight):
        if isinstance(new[a], dict):
            new[a][b] = weight
        elif isinstance(sample, tuple):
            new[a].append(tuple(b if part == _neighbour(sample, old) else weight if _is_number(part) else part for part in sample))
        else:
            new[a].append(b)

    names = list(new)
    for i in range(len(old), size):
        name = f"n{i}" if isinstance(names[0], str) else i + 1000
        new[name] = {} if isinstance(new[names[0]], dict) else []
        for other in rng.sample(names, min(each, len(names))):
            weight = rng.choice(weights) if weights else 1
            join(other, name, weight)
            if both:
                join(name, other, weight)
        names.append(name)
    return {node: (set(near) if isinstance(old.get(node), set) or isinstance(next(iter(old.values())), set) else near) for node, near in new.items()}


def bigger(old, kind, size, seed=1):
    """A value like `old`, `size` long. The same every time it's asked for."""
    rng = random.Random(f"{seed}:{size}")
    if kind == "number":
        return size
    if kind == "text":
        return _text(old, size, rng)
    if kind == "graph":
        return _graph(old, size, rng)
    if kind == "grid":
        cells = [cell for row in old for cell in row]
        return [[rng.choice(cells) for _ in range(size)] for _ in range(size)]
    items = list(old)
    if all(map(_is_number, items)):
        new = _numbers(items, size, rng)
    elif all(isinstance(item, str) for item in items) and len(set(items)) == len(items):
        new = [f"{items[i % len(items)]}{i // len(items) or ''}" for i in range(size)]
    else:
        new = [items[i % len(items)] for i in range(size)]
    return type(old)(new)


class _Swap(ast.NodeTransformer):
    def __init__(self, old, new):
        self.old, self.new = old, new

    def visit(self, node):
        return self.new if node is self.old else self.generic_visit(node)


def _program(source, index, size, seed=1):
    """The program with its input grown, compiled."""
    tree = ast.parse(source, tracer.FILENAME)
    node, _, kind = _candidates(tree)[index]
    value = node.start + size if kind == "length" else bigger(ast.literal_eval(node), kind, size, seed)
    new = ast.parse(repr(value), mode="eval").body
    for part in ast.walk(new):
        ast.copy_location(part, node)
    tree = tracer._LetStopsThrough().visit(_Swap(node, new).visit(tree))
    return compile(ast.fix_missing_locations(tree), tracer.FILENAME, "exec", dont_inherit=True)


# --- Counting ---------------------------------------------------------------------------


class TooLong(tracer.StopRun):
    pass


def count(source, code, limit=MOST_LINES, seconds=MOST_SECONDS):
    """How many lines of the program run, or an exception saying why it can't be told."""
    lines = 0
    output = tracer._Output()
    clock = tracer._Clock()
    now = clock.saved["monotonic"]
    deadline = now() + seconds

    def line(frame, event, arg):
        nonlocal lines
        if event == "line":
            lines += 1
            if lines > limit or (not lines & 511 and now() > deadline):
                raise TooLong("", "")
        return line

    def call(frame, event, arg):
        return line if frame.f_code.co_filename == tracer.FILENAME else None

    import sys

    with tracer.stand_ins(source, tracer._Input((), True, output), output, clock, seed=1) as module:
        saved = sys.gettrace()
        try:
            sys.settrace(call)
            exec(code, module.__dict__)
        except SystemExit:
            pass
        finally:
            sys.settrace(saved)
    return lines


def study(source, index):
    """Yields {size, lines} for each size, smallest first, then {done, why}."""
    kind = _candidates(ast.parse(source))[index][2]
    from time import monotonic

    start = monotonic()
    points = {}
    why = "size"

    def measure(size):
        nonlocal why
        if monotonic() - start > MOST_IN_ALL:
            why = "time"
            return False
        try:
            most = count(source, _program(source, index, size))
            if kind not in ("number", "length") and most < SHORT:
                for seed in range(2, TRIES + 1):
                    most = max(most, count(source, _program(source, index, size, seed)))
            points[size] = most
        except TooLong:
            why = "lines"
            return False
        except (KeyboardInterrupt, tracer.StopRun):
            raise
        except BaseException as exc:
            # Too small to work at all is fine. Breaking once it's big is the end.
            why = type(exc).__name__
            return None if not points else False
        return True

    stopped = None
    for size in SIZES[kind]:
        went = measure(size)
        if went:
            yield {"size": size, "lines": points[size]}
        elif went is False:
            stopped = size
            break
    if stopped and why == "lines" and points and len(points) < FEW_POINTS:
        # It grows too fast for sizes that double, so look closer in.
        reason, between = why, [s for s in range(min(points), stopped) if s not in points]
        for size in between[: FEW_POINTS - len(points)] if len(between) > FEW_POINTS else between:
            if measure(size):
                yield {"size": size, "lines": points[size]}
        why = reason
    yield {"done": True, "why": why}


def inputs_json(source):
    return json.dumps(inputs(source))


def study_json(source, index):
    for point in study(source, index):
        yield json.dumps(point)
