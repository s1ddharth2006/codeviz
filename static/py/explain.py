"""Lists what each statement in a program does, for the captions.

Nothing is run here. This only reads the code, and js/captions.js puts it together
with the values that were recorded. It's loaded into Pyodide by js/worker.js, next
to tracer.py.

The result is a dictionary:
    shapes   one entry per statement: its kind `k`, its first and last line, and its parts
    at       scope -> line -> which shape. A line with more than one statement on it is
             left out, because a step doesn't say which of them is running.
    params   scope -> the names a call fills in, without `self`
    classes  names of classes
    solid    classes whose objects always count as true, as nothing in them says otherwise
    once     functions of the main program whose name is never used for anything else
    rebound  names of Python's own, such as `len`, that the program uses for something else
    hidden   attributes that a class can answer for itself, so what an object holds isn't the whole story

Expressions are written as small trees, such as
    {"k": "item", "of": {"k": "name", "id": "nums"}, "key": {"k": "const", "v": 0}}
Anything that has no tree of its own is {"k": "code", "t": its text}.
"""

import ast
import builtins
import json
import re

from tracer import MAX_REPR, SAFE_INT, _short

COMPARE = {
    ast.Eq: "==", ast.NotEq: "!=", ast.Lt: "<", ast.LtE: "<=", ast.Gt: ">", ast.GtE: ">=",
    ast.Is: "is", ast.IsNot: "is not", ast.In: "in", ast.NotIn: "not in",
}
MATHS = {
    ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.FloorDiv: "//", ast.Mod: "%", ast.Div: "/",
    ast.Pow: "**", ast.BitAnd: "&", ast.BitOr: "|", ast.BitXor: "^", ast.LShift: "<<",
    ast.RShift: ">>", ast.MatMult: "@",
}
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
DEEPEST = 30  # Trees inside trees. Nobody could follow a caption for more, and Python would run out of room.
# These leave no step of their own at the top of a block, so not seeing one proves nothing.
SILENT = (ast.Global, ast.Nonlocal)


def _bound(node):
    """Every name that `node` gives a value to, and how many times."""
    found = []
    for n in ast.walk(node):
        if isinstance(n, ast.Name) and not isinstance(n.ctx, ast.Load):
            found.append(n.id)
        elif isinstance(n, (*FUNCTIONS, ast.ClassDef)):
            found.append(n.name)
        elif isinstance(n, ast.arg):
            found.append(n.arg)
        elif isinstance(n, (ast.Import, ast.ImportFrom)):
            found.extend((a.asname or a.name).split(".")[0] for a in n.names)
        elif isinstance(n, (ast.ExceptHandler, ast.MatchAs, ast.MatchStar)) and n.name:
            found.append(n.name)
        elif isinstance(n, ast.MatchMapping) and n.rest:
            found.append(n.rest)
    return found


class _Explainer:
    def __init__(self, source, tree):
        # Only these end a line for Python. splitlines() would also split at a form feed.
        self.lines = [line.encode() for line in re.split(r"\r\n|\r|\n", source)]
        self.shapes = []
        self.at = {}
        self.params = {}
        self.classes = []
        self.solid = []
        self.hidden = set()
        self.depth = 0
        bound = _bound(tree)
        # `from x import *` could bring in anything, even its own `len`.
        own = set(dir(builtins))
        self.builtins = set() if "*" in bound else own - set(bound)
        self.rebound = sorted(own - self.builtins)
        self.bound = bound
        self.once = [n.name for n in tree.body if isinstance(n, FUNCTIONS) and bound.count(n.name) == 1]
        self.block(tree.body, ["<module>"], frozenset())

    # --- Expressions ---

    def text(self, node):
        """The code as it was written, on one line. Left out if it's too long to quote."""
        if node.lineno == node.end_lineno and node.lineno <= len(self.lines):
            text = self.lines[node.lineno - 1][node.col_offset : node.end_col_offset].decode()
        else:
            text = " ".join(ast.unparse(node).split())
        return text if len(text) <= MAX_REPR else ""

    def side(self, node):
        """One side of a comparison, in the brackets it needs."""
        loose = (ast.Compare, ast.BoolOp, ast.IfExp, ast.Lambda, ast.NamedExpr)
        text = self.text(node)
        return f"({text})" if isinstance(node, loose) or (isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.Not)) else text

    def constant(self, value):
        """A constant, written the way tracer.py writes values."""
        kind = type(value)
        if value is None or (kind is int and abs(value) < SAFE_INT):
            return value
        return {"type": kind.__name__, "repr": _short(repr(value))}

    def tree(self, node):
        self.depth += 1
        try:
            more = self.parts(node) if self.depth < DEEPEST else None
        finally:
            self.depth -= 1
        return more or {"k": "code", "t": self.text(node)}

    def parts(self, node):
        tree = self.tree
        if isinstance(node, ast.Constant):
            return {"k": "const", "v": self.constant(node.value)}
        if isinstance(node, ast.Name):
            # A name this function owns is never looked for in the main program.
            return {"k": "name", "id": node.id, **({"own": True} if node.id in self.own else {})}
        if isinstance(node, ast.Attribute):
            return {"k": "attr", "of": tree(node.value), "name": node.attr}
        if isinstance(node, ast.Subscript):
            part = node.slice
            if not isinstance(part, ast.Slice):
                return {"k": "item", "of": tree(node.value), "key": tree(part)}
            if part.step is None:
                low, high = (p and tree(p) for p in (part.lower, part.upper))
                return {"k": "slice", "of": tree(node.value), "low": low, "high": high, "t": self.text(node)}
        elif isinstance(node, ast.BinOp):
            return {"k": "op", "op": MATHS[type(node.op)], "a": tree(node.left), "b": tree(node.right)}
        elif isinstance(node, ast.UnaryOp):
            if isinstance(node.op, ast.USub):
                if isinstance(node.operand, ast.Constant) and type(node.operand.value) in (int, float):
                    return {"k": "const", "v": self.constant(-node.operand.value)}
                return {"k": "neg", "a": tree(node.operand)}
            if isinstance(node.op, ast.Not):
                return {"k": "not", "a": tree(node.operand), "t": self.text(node)}
        elif isinstance(node, ast.BoolOp):
            kind = "and" if isinstance(node.op, ast.And) else "or"
            return {"k": kind, "parts": [tree(v) for v in node.values], "t": self.text(node)}
        elif isinstance(node, ast.Compare):
            sides = [node.left, *node.comparators]
            pairs = [
                {"k": "compare", "op": COMPARE[type(op)], "a": tree(a), "b": tree(b), "t": f"{self.side(a)} {COMPARE[type(op)]} {self.side(b)}"}
                for op, a, b in zip(node.ops, sides, sides[1:])
            ]
            # `a < b < c` asks `a < b and b < c`
            return {**pairs[0], "t": self.text(node)} if len(pairs) == 1 else {"k": "and", "parts": pairs, "t": self.text(node)}
        elif isinstance(node, ast.Call):
            return self.call(node)
        elif isinstance(node, ast.Yield) and node.value:
            return {"k": "code", "t": self.text(node), "yields": True}
        elif isinstance(node, ast.Lambda):
            return {"k": "code", "t": self.text(node), "lambda": True}
        elif isinstance(node, (ast.List, ast.Tuple)) and not any(isinstance(e, ast.Starred) for e in node.elts):
            return {"k": type(node).__name__.lower(), "parts": [tree(e) for e in node.elts], "t": self.text(node)}
        return None

    def call(self, node):
        func, text = node.func, self.text(node)
        simple = not node.keywords and not any(isinstance(a, ast.Starred) for a in node.args)
        args = [self.tree(a) for a in node.args] if simple else None
        if isinstance(func, ast.Name):
            builtin = func.id in self.builtins
            if builtin and func.id == "len" and args and len(args) == 1:
                return {"k": "len", "a": args[0]}
            more = {"builtin": True} if builtin else {}
            if builtin and func.id == "print":
                more |= self.shown(node)
            return {"k": "call", "name": func.id, "args": args, "t": text, **more}
        if isinstance(func, ast.Attribute):
            return {"k": "call", "name": func.attr, "on": self.tree(func.value), "args": args, "t": text}
        return {"k": "code", "t": text}

    def shown(self, node):
        """How a print puts its values together, if the program spells that out."""
        marks = {"sep": " ", "end": "\n"}
        for key in node.keywords:
            if key.arg not in marks or not isinstance(key.value, ast.Constant) or not isinstance(key.value.value, str):
                return {}
            marks[key.arg] = key.value.value
        values = [{**self.tree(a.value), "spread": True} if isinstance(a, ast.Starred) else self.tree(a) for a in node.args]
        return {"shown": values, **marks}

    def calls(self, node):
        """Calls that might run the visitor's own functions, outermost first."""
        found = []
        for n in ast.walk(node):
            if isinstance(n, ast.Call) and not (isinstance(n.func, ast.Name) and n.func.id in self.builtins):
                name = n.func.id if isinstance(n.func, ast.Name) else getattr(n.func, "attr", None)
                found.append([name, self.text(n.func)])
        return found

    # --- Statements ---

    def block(self, body, scope, own):
        for node in body:
            self.own = own
            self.statement(node, scope, own)

    def add(self, scope, first, last, shape):
        """Remember a statement, or that its line has several."""
        lines = self.at.setdefault(".".join(scope), {})
        self.shapes.append({**shape, "first": first, "last": last})
        for line in range(first, last + 1):
            lines[line] = None if line in lines else len(self.shapes) - 1

    def statement(self, node, scope, own):
        if isinstance(node, FUNCTIONS):
            self.function(node, scope, own)
            return
        if isinstance(node, ast.ClassDef):
            self.new_class(node)
            first = min([node.lineno, *(d.lineno for d in node.decorator_list)])
            self.add(scope, first, node.lineno, {"k": "class", "name": node.name})
            inside = [] if scope == ["<module>"] else scope
            for child in node.body:
                if isinstance(child, (*FUNCTIONS, ast.ClassDef)):  # the rest of a class's body has no steps
                    self.inner(child, [*inside, node.name], own)
            return

        blocks = [getattr(node, name, None) or [] for name in ("body", "orelse", "finalbody")]
        blocks += [part.body for name in ("handlers", "cases") for part in getattr(node, name, [])]
        starts = [b[0].lineno for b in blocks if b]
        last = max(node.lineno, min(starts) - 1) if starts else node.end_lineno
        shape = self.shape(node)
        if isinstance(node, (ast.If, ast.While, ast.For)):
            shape["body"] = [node.body[0].lineno, node.body[-1].end_lineno]
            if node.body[0].lineno <= last or node.body[0].lineno == node.lineno:
                shape["inline"] = True  # `if x: y = 1`
            opening = node.body[0]
            if isinstance(opening, SILENT) or (isinstance(opening, ast.Expr) and isinstance(opening.value, ast.Constant)):
                shape["silent"] = True
        if shape.get("inline"):
            # The whole line is one step, so what's inside is part of it.
            if node.end_lineno == node.lineno:
                self.add(scope, node.lineno, node.lineno, shape)
                return
        self.add(scope, node.lineno, last, shape)
        for body in blocks:
            self.block(body, scope, own)

    def inner(self, node, scope, own):
        """A function or class inside a class, whose own line isn't a step."""
        if isinstance(node, FUNCTIONS):
            self.function(node, scope, own, seen=False)
        else:
            self.new_class(node)
            for child in node.body:
                if isinstance(child, (*FUNCTIONS, ast.ClassDef)):
                    self.inner(child, [*scope, node.name], own)

    def new_class(self, node):
        self.classes.append(node.name)
        methods = {name for child in node.body for name in _bound(child)}
        for child in node.body:
            # Properties, and descriptors such as `size = Positive()`
            if isinstance(child, FUNCTIONS) and child.decorator_list:
                self.hidden.add(child.name)
            elif isinstance(child, ast.Assign) and isinstance(child.value, ast.Call):
                self.hidden.update(_bound(child))
        parents = all(isinstance(b, ast.Name) and b.id in (*self.solid, "object") for b in node.bases)
        if parents and not node.keywords and self.bound.count(node.name) == 1 and not methods & {"__bool__", "__len__"}:
            self.solid.append(node.name)

    def function(self, node, scope, own, seen=True):
        if seen:
            first = min([node.lineno, *(d.lineno for d in node.decorator_list)])
            last = max(node.lineno, node.body[0].lineno - 1)
            shape = {"k": "def", "name": node.name}
            if node.decorator_list:
                shape["dressed"] = True
            self.add(scope, first, min(last, node.body[0].lineno), shape)
        inside = [node.name] if scope == ["<module>"] else [*scope, node.name]
        a = node.args
        names = [p.arg for p in (*a.posonlyargs, *a.args, a.vararg, *a.kwonlyargs, a.kwarg) if p]
        self.params[".".join(inside)] = [n for i, n in enumerate(names) if i or n not in ("self", "cls")]
        shared = {n for s in ast.walk(node) if isinstance(s, ast.Global) for n in s.names}
        mine = own | (set(_bound(node)) - {node.name} | set(names)) - shared
        self.block(node.body, [*inside, "<locals>"], frozenset(mine))

    def shape(self, node):
        if isinstance(node, ast.Assign):
            return self.assign(node)
        if isinstance(node, ast.AnnAssign) and node.value:
            return {"k": "set", "to": [self.target(node.target)], "value": self.tree(node.value), "calls": self.calls(node.value)}
        if isinstance(node, ast.AugAssign):
            return {
                "k": "change", "to": self.target(node.target), "op": MATHS[type(node.op)],
                "value": self.tree(node.value), "t": self.text(node.value), "calls": self.calls(node),
            }
        if isinstance(node, (ast.If, ast.While)):
            kind = "if" if isinstance(node, ast.If) else "while"
            return {"k": kind, "test": self.tree(node.test), "t": self.text(node.test), "calls": self.calls(node.test)}
        if isinstance(node, ast.For):
            return {"k": "for", "to": self.target(node.target), "over": self.tree(node.iter), "t": self.text(node.iter)}
        if isinstance(node, ast.Return):
            value = node.value and self.tree(node.value)
            return {"k": "return", "value": value, "t": node.value and self.text(node.value), "calls": self.calls(node)}
        if isinstance(node, ast.Assert):
            return {"k": "assert", "t": self.text(node.test)}
        if isinstance(node, ast.Delete):
            return {"k": "del", "t": ", ".join(self.text(t) for t in node.targets)}
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            source = node.module if isinstance(node, ast.ImportFrom) else None
            return {"k": "import", "names": [a.name for a in node.names], "source": source}
        if isinstance(node, (ast.Break, ast.Continue, ast.Pass)):
            return {"k": type(node).__name__.lower()}
        if isinstance(node, ast.Try) and node.handlers:
            return {"k": "try"}
        if isinstance(node, ast.Expr):
            if isinstance(node.value, ast.Yield) and node.value.value:
                return {"k": "yield", "value": self.tree(node.value.value), "t": self.text(node.value.value)}
            value = self.tree(node.value)
            if value["k"] == "call":
                return {"k": "do", "value": value, "calls": self.calls(node.value)}
        return {"k": "other"}

    def target(self, node):
        if isinstance(node, (ast.Tuple, ast.List)):
            return {"k": "tuple", "parts": [self.target(e) for e in node.elts], "t": self.text(node)}
        return self.tree(node)

    def assign(self, node):
        target, value = node.targets[0], node.value
        if len(node.targets) == 1 and isinstance(target, ast.Tuple) and isinstance(value, ast.Tuple):
            left, right = ([ast.dump(e).replace("Store()", "Load()") for e in side.elts] for side in (target, value))
            if len(left) == 2 and left == right[::-1]:
                return {"k": "swap", "a": self.tree(value.elts[1]), "b": self.tree(value.elts[0])}
        return {
            "k": "set", "to": [self.target(t) for t in node.targets], "value": self.tree(value),
            "t": self.text(value), "calls": self.calls(value),
        }


def explain(source):
    made = _Explainer(source, ast.parse(source))
    at = {scope.removesuffix(".<locals>"): {n: i for n, i in lines.items() if i is not None} for scope, lines in made.at.items()}
    return {"shapes": made.shapes, "at": at, "params": made.params, "classes": made.classes, "solid": made.solid, "once": made.once, "rebound": made.rebound, "hidden": sorted(made.hidden)}


def explain_json(source):
    try:
        return json.dumps(explain(source), separators=(",", ":"))
    except Exception:  # a program can still be watched without captions
        return "null"
