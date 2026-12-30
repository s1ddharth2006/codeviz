"""Guesses how a program's time and space grow with its input.

It reads the code and never runs it. It works out how often each loop goes round,
how recursion splits a problem up, what built-in functions cost and what gets
bigger in memory. No method can do this for every program, so the answer is a
guess, and it comes with the reasons for it.

Time is for the worst case unless it says otherwise. Space counts everything the
code makes, its result included, but not the input it's given.
"""

import ast
import json
import re

from growth import FACTORIAL, ONE, add, exponential, log, mul, names, power, replace, score, size

GRAPH_NAME = re.compile(r"^(g|(\w*_)?graph(_\w+)?|adj\w*|neighbou?rs?|network|roads?|edges_from|prereq\w*)$", re.I)
FIXED_NAME = re.compile(r"^([A-Z][A-Z0-9_]*|dirs?|directions|moves|steps|vowels|pairs|brackets|alphabet|mod|inf|roman\w*)$")
NEXT = {"next", "nxt", "prev", "previous", "parent"}
SIDES = {"left", "right"}
KIDS = {"children", "kids", "child"}
MARKS = re.compile(r"visit|seen|explor|done|mark|memo|cache|came_from|dist", re.I)

FREE = {
    "len", "abs", "print", "ord", "chr", "int", "float", "bool", "isinstance", "round", "divmod", "pow",
    "input", "id", "hash", "next", "type", "super", "getattr", "setattr", "hasattr", "repr", "callable", "bin", "hex",
}
LAZY = {"enumerate", "zip", "reversed", "iter", "map", "filter"}
WHOLE = {"sum", "min", "max", "any", "all", "list", "set", "tuple", "dict", "frozenset", "str", "sorted", "Counter", "deque", "defaultdict", "OrderedDict"}
MADE = {"list": "list", "set": "set", "tuple": "list", "dict": "dict", "frozenset": "set", "sorted": "list", "Counter": "dict", "deque": "deque", "defaultdict": "dict", "OrderedDict": "dict", "str": "str"}
WHOLE_METHODS = {"index", "count", "remove", "reverse", "copy", "split", "join", "replace", "lower", "upper", "strip", "lstrip", "rstrip", "startswith", "endswith", "find", "extend", "update", "union", "intersection", "difference", "isalpha", "isdigit", "isalnum", "title", "islower", "isupper", "insert", "most_common"}
LISTS = ("list", "str", "deque")
ALPHABETS = {26, 52, 62, 128, 256}  # a place for each letter: the same however long the text is


class Value:
    """What's known about a variable: its kind, how big it is, and what's in it."""

    def __init__(self, kind=None, cost=ONE, item=None, name=None, universe=None):
        self.kind = kind
        self.size = cost
        self.item = item
        self.name = name
        self.universe = universe  # how many different values it could take
        self.sample = False  # stands for input of any size
        self.growing = False  # being filled by a loop

    def inside(self):
        if self.item is None and self.kind == "str":
            self.item = Value("str", ONE)
        if self.item is None:
            deeper = f"{self.name}[]" if self.name else None
            self.item = Value(None, size(deeper) if deeper else ONE, name=deeper)
        return self.item


class Tally:
    """Costs within one block, each with the lines that led to it."""

    def __init__(self):
        self.time = []  # (cost, worst cost, reasons)
        self.space = []  # (cost, worst, reasons): made and dropped again, so loops don't multiply it
        self.grown = []  # [name, cost, cap, reasons, held]: kept, so loops do, unless held
        self.once = []  # (names, cost, worst, reasons): total over every enclosing loop

    def spend(self, cost, reasons, worst=None):
        self.time.append((cost, worst or cost, reasons))

    def total(self):
        return add(ONE, *(t[0] for t in self.time)), add(ONE, *(t[1] for t in self.time))


class Summary:
    def __init__(self, time, worst, space, returned, why_time, why_space, sweeps=False, rough=False, tight=None):
        self.tight = tight or space  # the most space, where that differs
        self.time, self.worst, self.space, self.returned = time, worst, space, returned
        self.why_time, self.why_space, self.sweeps, self.rough = why_time, why_space, sweeps, rough


def assigned(node, skip=None):
    """Names given a new value anywhere inside, leaving out one inner statement."""
    found = set()

    def walk(n):
        if n is skip or isinstance(n, (ast.FunctionDef, ast.Lambda)):
            return
        if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store):
            found.add(n.id)
        elif isinstance(n, ast.Attribute) and isinstance(n.ctx, ast.Store):
            found.add(path(n))
        for child in ast.iter_child_nodes(n):
            walk(child)

    for child in ast.iter_child_nodes(node):
        walk(child)
    return found


def path(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        inner = path(node.value)
        return inner and f"{inner}.{node.attr}"
    return None


def used(node):
    return {p for n in ast.walk(node) if (p := path(n))}


def directly(node):
    """Names used in it, but not the ones only used to look something up."""
    if isinstance(node, ast.Subscript):
        return set()
    if path(node):
        return {path(node)}
    return set().union(*(directly(child) for child in ast.iter_child_nodes(node)))


def counted(node):
    """Names used as numbers in it: `limit` in `limit + 1`, but not nums in `len(nums)`."""
    if isinstance(node, (ast.Call, ast.Subscript)):
        return set()
    if isinstance(node, ast.Name):
        return {node.id}
    return set().union(*(counted(child) for child in ast.iter_child_nodes(node)))


def number(node):
    if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
        inner = number(node.operand)
        return None if inner is None else -inner
    return node.value if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) else None


def is_halving(node, of=None):
    """Contains `x // 2`, `x / 2` or `x >> 1`."""
    for n in ast.walk(node):
        if isinstance(n, ast.BinOp):
            by = number(n.right)
            if (isinstance(n.op, (ast.FloorDiv, ast.Div)) and by and by >= 2) or (isinstance(n.op, ast.RShift) and by):
                if of is None or of & used(n.left):
                    return True
    return False


def is_doubling(node, of):
    for n in ast.walk(node):
        if isinstance(n, ast.BinOp) and isinstance(n.op, (ast.Mult, ast.LShift)):
            for a, b in ((n.left, n.right), (n.right, n.left)):
                if (number(b) or 0) >= (1 if isinstance(n.op, ast.LShift) else 2) and of & used(a):
                    return True
    return False


def pops_from(node, name):
    """Whether something inside takes items out of the collection `name`."""
    for n in ast.walk(node):
        if isinstance(n, ast.Call):
            if isinstance(n.func, ast.Attribute) and n.func.attr in ("pop", "popleft", "popitem", "get", "remove"):
                holder = n.func.value
                while isinstance(holder, ast.Subscript):  # pegs[start].pop()
                    holder = holder.value
                if path(holder) == name:
                    return True
            if n.args and path(n.args[0]) == name and (path(n.func) or "").split(".")[-1] in ("heappop", "heapreplace"):
                return True
    return False


def pushes_to(node, name):
    for n in ast.walk(node):
        if isinstance(n, ast.Call):
            if isinstance(n.func, ast.Attribute) and n.func.attr in ("append", "appendleft", "add", "put", "extend", "push") and path(n.func.value) == name:
                return True
            if n.args and path(n.args[0]) == name and (path(n.func) or "").split(".")[-1] == "heappush":
                return True
        elif isinstance(n, ast.AugAssign) and path(n.target) == name:
            return True
        elif isinstance(n, ast.Assign) and path(n.targets[0]) == name and isinstance(n.value, ast.BinOp) and isinstance(n.value.op, ast.Add) and name in used(n.value):
            return True
    return False


def leaves(block):
    return bool(block) and isinstance(block[-1], (ast.Return, ast.Raise, ast.Continue, ast.Break))


class Reader:
    """Reads one block of code: the main program or one function."""

    def __init__(self, program, values, function=None, owner=None, outer=None, main=None):
        self.program = program
        self.values = values
        self.function = function
        self.owner = owner  # the class it belongs to
        self.outer = outer
        self.usual = main  # the size to assume when nothing else says
        self.tallies = [Tally()]
        self.loops = []  # enclosing loops, innermost last
        self.queues = []  # collections that enclosing `while` loops are working through
        self.guards = []
        self.returned = None
        self.selfcalls = []
        self.read = False  # whether the whole body has been read
        self.local = {}
        self.rough = False
        self.top = function is None
        self.building = None  # the data being put together, if its length is written in the program

    @property
    def main(self):
        if self.usual:
            return self.usual
        known = [v.size for v in self.values.values() if v.size != ONE and len(names(v.size)) == 1]
        return known[0] if known else size("n")

    # --- Keeping count ---

    @property
    def tally(self):
        return self.tallies[-1]

    def spend(self, cost, line, text=None, *costs, worst=None):
        if cost != ONE or text:
            self.tally.spend(cost, [(line, text, costs)] if text else [], worst)

    def make(self, cost, line, text, *costs):
        if cost != ONE:
            self.tally.space.append((cost, cost, [(line, text, costs)]))

    def grow(self, name, cost, line, cap=None):
        new = (name or "").startswith("new ")
        text = "a {name} is made here" if new else "{name} gets bigger here"
        self.tally.grown.append([name, cost, cap, [(line, text, (name,))], None])

    def look(self, name):
        reader = self
        while reader:
            if name in reader.values:
                return reader.values[name]
            reader = reader.outer
        return None

    # --- Statements ---

    def block(self, statements):
        for statement in statements:
            method = getattr(self, f"on_{type(statement).__name__}", None)
            if method:
                method(statement)
            else:
                for child in ast.iter_child_nodes(statement):
                    if isinstance(child, ast.expr):
                        self.value(child)
                    elif isinstance(child, ast.stmt):
                        self.block([child])

    def on_FunctionDef(self, node):
        self.local[node.name] = node
        self.values.pop(node.name, None)

    on_AsyncFunctionDef = on_FunctionDef

    def on_ClassDef(self, node):
        pass

    def on_Import(self, node):
        pass

    on_ImportFrom = on_Import

    # --- Data of a fixed length ---
    #
    # In the main program, `[3, 1, 2]` stands for a list of any length. So do
    # `[0] * 10` and `[i for i in range(10)]`: the 10 only says how long it is today.

    def builds(self, node):
        """Whether this puts together a collection."""
        if isinstance(node, (ast.ListComp, ast.SetComp, ast.DictComp)):
            return True
        if isinstance(node, ast.Call):
            name = path(node.func) or ""
            return bool(node.args) and (name in MADE or name == "range" or isinstance(node.func, ast.Attribute) and node.func.attr == "join")
        if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Mult, ast.Add)):
            parts = (node.left, node.right)
            return any(self.builds(p) or isinstance(p, ast.List) or isinstance(p, ast.Constant) and isinstance(p.value, str) for p in parts)
        return isinstance(node, ast.Subscript) and isinstance(node.slice, ast.Slice) and self.builds(node.value)

    def build(self, name, node):
        """The value of something that's about to be called `name`."""
        if not self.top or self.loops or not name or "." in name or FIXED_NAME.match(name) or not self.builds(node):
            return self.value(node)
        return self.value_as(name, node)

    def value_as(self, name, node):
        self.building, before = name, self.building
        value = self.value(node)
        self.building = before
        return value

    def deeper(self):
        """The name for what's inside the data being built."""
        return self.building and f"{self.building}[]"

    def length(self, node, cost):
        """What a number stands for when it says how much data to build."""
        many = number(node)
        return size(self.building) if self.building and cost == ONE and many and many > 1 and many not in ALPHABETS else cost

    def on_Return(self, node):
        if node.value is None:
            return
        value = self.value(node.value)
        if self.returned is None or score(value.size) > score(self.returned.size) or self.returned.kind is None:
            self.returned = value

    def on_Assign(self, node):
        name = path(node.targets[0])
        value = self.build(name, node.value)
        old = self.look(name) if name and self.loops else None
        if old and old.kind in ("list", "str") and isinstance(node.value, ast.BinOp) and isinstance(node.value.op, ast.Add) and name in used(node.value):
            self.grow(name, ONE, node.lineno)
            return
        for target in node.targets:
            self.store(target, value, node.value)

    def on_AnnAssign(self, node):
        if node.value:
            self.store(node.target, self.build(path(node.target), node.value), node.value)

    def on_AugAssign(self, node):
        value = self.value(node.value)
        name = path(node.target)
        old = self.look(name) if name else None
        if isinstance(node.op, ast.Add) and old and old.kind in ("list", "str"):
            many = value.size if value.kind == "list" else ONE
            self.spend(many, node.lineno)
            self.grow(name, many, node.lineno)
        elif isinstance(node.target, ast.Subscript):
            self.store(node.target, value, node.value)

    def store(self, target, value, source=None):
        if isinstance(target, (ast.Tuple, ast.List)):
            whole = isinstance(source, (ast.Tuple, ast.List)) and len(source.elts) == len(target.elts)
            for i, part in enumerate(target.elts):
                if whole:
                    self.store(part, self.value(source.elts[i], quiet=True), source.elts[i])
                else:
                    self.store(part, Value(None, ONE, universe=value.universe or value.inside().universe))
            return
        if isinstance(target, ast.Subscript):
            holder = self.value(target.value, quiet=True)
            key = self.value(target.slice)
            name = path(target.value)
            if holder.kind == "dict" and name:
                self.grow(name, self.kept(value, source), target.lineno, key.universe)
            return
        name = path(target)
        if not name:
            return
        if isinstance(target, ast.Attribute) and target.attr in NEXT | SIDES and isinstance(target.value, ast.Name):
            holder = self.look(target.value.id)
            if holder and value.kind == "node" and score(value.size) > score(holder.size):
                holder.size, holder.kind = value.size, "node"
            return
        if self.top and source is not None and self.is_input(source) and not FIXED_NAME.match(name):
            # In the main program, data written out by hand stands for input of any size.
            value = Value(value.kind, size(name), None if value.kind in ("list", "dict") else value.item, name=name)
            if GRAPH_NAME.match(name):
                value.kind = "graph"
        elif value.name is None or value.name not in names(value.size):
            value = Value(value.kind, value.size, value.item, name=name, universe=value.universe)
        if value.kind in ("list", "dict", "set", "deque") and value.item is None:
            value.item = Value(None, ONE)
            if self.top and value.size == size(name):
                value.item = Value(None, size(f"{name}[]"), name=f"{name}[]")
        self.values[name] = value

    def kept(self, value, source):
        """Room one stored item takes: more than 1 if it's a new collection."""
        fresh = isinstance(source, (ast.ListComp, ast.Subscript, ast.BinOp, ast.Call))
        if isinstance(source, ast.Name) and self.loops:
            fresh = self.remade(self.loops[-1], source.id)
        fresh = fresh and value.kind in ("list", "str", "dict", "set")
        return value.size if fresh and value.size != ONE else ONE

    def is_input(self, node):
        if isinstance(node, (ast.List, ast.Dict, ast.Set, ast.Tuple)):
            return bool(list(ast.iter_child_nodes(node))[:1]) and any(isinstance(n, ast.expr) for n in ast.iter_child_nodes(node))
        if isinstance(node, ast.Constant):
            return node.value is None or (isinstance(node.value, (int, str)) and node.value not in (0, 1, ""))
        if isinstance(node, ast.UnaryOp):
            return self.is_input(node.operand)
        if isinstance(node, ast.Call):
            name = path(node.func)
            if name in self.program.classes:
                return True
            return name in ("list", "tuple", "set", "dict", "int", "input", "random.sample", "str")
        return False

    def on_If(self, node):
        self.value(node.test)
        marks = self.new_mark(node)
        self.guards.append(marks)
        before = dict(self.values)
        self.block(node.body)
        self.guards.pop()
        after = self.values
        self.values = dict(before)
        self.block(node.orelse)
        # Keep whichever branch says more about each variable.
        for name, value in after.items():
            now = self.values.get(name)
            if now is None or now.kind in (None, "none") or score(value.size) > score(now.size):
                self.values[name] = value

    def new_mark(self, node):
        """`if nb not in visited:` with nb then added to it: each nb gets here once."""
        for n in ast.walk(node.test):
            if isinstance(n, ast.Compare) and len(n.ops) == 1 and isinstance(n.ops[0], ast.NotIn):
                holder = path(n.comparators[0])
                if holder and (pushes_to(ast.Module(node.body, []), holder) or self.sets_key(node.body, holder)):
                    return self.value(n.left, quiet=True).universe
            if isinstance(n, ast.Compare) and isinstance(n.ops[0], ast.Eq) and number(n.comparators[0]) == 0 and isinstance(n.left, ast.Subscript):
                return self.value(n.left.slice, quiet=True).universe  # a count can only reach 0 once
        return None

    @staticmethod
    def sets_key(body, holder):
        return any(
            isinstance(n, ast.Subscript) and isinstance(n.ctx, ast.Store) and path(n.value) == holder
            for statement in body for n in ast.walk(statement)
        )

    # --- Loops ---

    def on_For(self, node):
        source = self.value(node.iter)
        if self.top and (self.is_long(node.iter) or self.gathers(node)):
            what = "range" if isinstance(node.iter, ast.Call) else "list"
            many = size(f"the {what} on line {node.lineno}")
            source = Value("list", many, item=Value("int", many) if what == "range" else source.item)
            source.item.sample = True
        walked = self.walks_links(node)
        rounds, text = walked or source.size, "this loop runs {} times"
        queue = self.walks_queue(node.iter)
        if queue:
            rounds, text = ONE, "this loop empties {name} one level at a time, so it adds nothing extra"
        skip = self.skips(node)
        if skip:
            rounds, text = skip, "each round takes bigger steps, so this adds up to about {} rounds for each"
        self.enter(node)
        self.fill(node, rounds)
        self.bind(node.target, source)
        self.block(node.body)
        self.leave(node, rounds, text, [rounds] if not queue else [queue])
        self.block(node.orelse)

    on_AsyncFor = on_For

    def bind(self, target, source):
        item = source.inside()
        if isinstance(target, (ast.Tuple, ast.List)):
            parts = getattr(source, "parts", None)
            for i, part in enumerate(target.elts):
                if parts and i < len(parts):
                    self.bind_one(part, parts[i])
                else:
                    self.bind_one(part, Value(None, ONE, universe=item.universe))
        else:
            self.bind_one(target, item)

    def bind_one(self, target, value):
        if isinstance(target, (ast.Tuple, ast.List)):
            for part in target.elts:
                self.bind_one(part, Value(None, ONE, universe=value.universe))
        elif isinstance(target, ast.Name):
            self.values[target.id] = value

    @staticmethod
    def is_long(node):
        """Data to work through, and not a few fixed cases."""
        if isinstance(node, ast.Constant):
            return isinstance(node.value, str) and len(node.value) > 3
        if isinstance(node, ast.Call) and path(node.func) == "range":
            return any((number(a) or 0) > 10 for a in node.args)
        return isinstance(node, (ast.List, ast.Tuple)) and len(node.elts) > 3

    def gathers(self, node):
        """`for i in range(5): items.append(i)` builds data too."""
        call = node.iter
        if self.loops or not (isinstance(call, ast.Call) and path(call.func) == "range" and call.args):
            return False
        ends = [number(a) for a in call.args]
        if None in ends or max(ends) < 2 or max(ends) in ALPHABETS:
            return False
        return any(v.kind in ("list", "str", "deque", "dict", "set") and pushes_to(node, name) and not self.remade(node, name) for name, v in self.values.items())

    def walks_links(self, node):
        """`for _ in range(k): curr = curr.next` can't outrun the list."""
        for n in node.body:
            if isinstance(n, ast.Assign) and isinstance(n.value, ast.Attribute) and n.value.attr in NEXT and path(n.targets[0]) == path(n.value.value):
                holder = self.look(path(n.value.value))
                return holder.size if holder and holder.size != ONE else self.main
        return None

    def walks_queue(self, node):
        """`for _ in range(len(queue))` inside `while queue`."""
        if isinstance(node, ast.Call) and path(node.func) == "range" and len(node.args) == 1:
            inner = node.args[0]
            if isinstance(inner, ast.Name) and isinstance(self.program.assigns(self, inner.id), ast.Call):
                inner = self.program.assigns(self, inner.id)
            if isinstance(inner, ast.Call) and path(inner.func) == "len" and path(inner.args[0]) in self.queues:
                return path(inner.args[0])
        return path(node) if path(node) in self.queues else None

    def skips(self, node):
        """`range(i * i, n, i)`: over all i, the rounds add up to n log n."""
        call = node.iter
        if isinstance(call, ast.Call) and path(call.func) == "range" and len(call.args) == 3:
            step = path(call.args[2])
            for loop in reversed(self.loops):
                if isinstance(loop, ast.For) and step in used(loop.target):
                    whole, outer = self.value(call.args[1], quiet=True).size, loop.rounds
                    return log(whole) if score(outer) >= score(whole) else mul(whole, power(outer, -1), log(whole))
        return None

    def enter(self, node):
        self.loops.append(node)
        node.rounds = self.value(node.iter, quiet=True).size if isinstance(node, (ast.For, ast.AsyncFor)) else ONE
        self.tallies.append(Tally())

    def fill(self, node, rounds):
        """A collection added to in a loop holds up to one item for each round."""
        if rounds == ONE:
            return
        for name, value in list(self.everything().items()):
            if value.kind in ("list", "str", "deque", "dict", "set") and (value.size == ONE or value.growing) and not self.remade(node, name):
                if pushes_to(node, name) or value.kind == "dict" and self.sets_key(node.body, name):
                    value.size = mul(value.size, rounds)
                    value.growing = True

    @staticmethod
    def remade(node, name):
        """Whether each round starts it again from nothing."""
        return any(
            isinstance(n, ast.Assign) and any(path(t) == name for t in n.targets) and name not in used(n.value) for n in ast.walk(node)
        )

    def everything(self):
        found, reader = {}, self
        while reader:
            found = {**reader.values, **found}
            reader = reader.outer
        return found

    def leave(self, node, rounds, text, costs, once=None, extra=ONE):
        """Fold a finished loop into the block around it."""
        self.loops.pop()
        inner = self.tallies.pop()
        reason = (node.lineno, text, tuple(costs))
        changed = assigned(node)
        outer = Tally()
        for names_, cost, worst, reasons in inner.once:
            skip = getattr(self, "_node_of", {}).get(id(reasons[0]))
            reset = names_ and names_ & assigned(node, skip) and not self.picks_up(node, names_)
            if reset:
                inner.spend(cost, reasons, worst)
            else:
                outer.once.append((names_, cost, worst, reasons))
        outer.spend(rounds, [reason])
        for cost, worst, reasons in inner.time:
            outer.spend(mul(rounds, cost), [reason, *reasons] if rounds != ONE or not reasons else reasons, mul(rounds, worst))
        if extra != ONE:
            outer.spend(mul(rounds, extra), [reason])
        self.tally.space += inner.space
        for name, cost, cap, reasons, held in inner.grown:
            if name in changed and self.remade(node, name) and not (name or "").startswith("self."):
                self.tally.space.append((cost, cost, reasons))
            else:
                total = cost if held is not None and not held & changed else mul(rounds, cost)
                if cap and score(total) > score(cap):
                    total = cap
                self.tally.grown.append([name, total, cap, reasons, once if held is None else held])
        if once is None:
            for cost, worst, reasons in outer.time:
                self.tally.spend(cost, reasons, worst)
        else:
            total, worst = outer.total()
            best = self.pick(outer.time, total)
            self.remember(best, node)
            self.tally.once.append((once, total, worst, best))
        self.tally.once += outer.once

    @staticmethod
    def picks_up(node, names_):
        """`j = i`, then on to the end of a run, then `i = j`: nothing is seen twice."""
        copies = {(path(n.targets[0]), path(n.value)) for n in ast.walk(node) if isinstance(n, ast.Assign) and isinstance(n.value, ast.Name)}
        return any((a, b) in copies and (b, a) in copies for a in names_ for b in {y for _, y in copies})

    def remember(self, reasons, node):
        if not hasattr(self, "_node_of"):
            self._node_of = {}
        if reasons:
            self._node_of[id(reasons[0])] = node

    @staticmethod
    def pick(entries, total):
        """The reasons behind the biggest part of a total."""
        with_reasons = [e for e in entries if e[-1]]
        if not with_reasons:
            return [(0, "", ())]
        looping = lambda reasons: sum("loop" in (t or "") or "itself" in (t or "") for _, t, _ in reasons)
        return max(with_reasons, key=lambda e: (round(score(e[0]), 6), looping(e[-1]), -len(e[-1])))[-1]

    def on_While(self, node):
        self.value(node.test)
        rounds, text, costs, once, queue, extra = self.while_rounds(node)
        self.enter(node)
        node.rounds = rounds
        if queue:
            self.queues.append(queue)
        self.fill(node, rounds)
        self.block(node.body)
        if queue:
            self.queues.pop()
            pushed = [g for g in self.tally.grown if g[0] == queue]
            if extra != ONE and pushed:  # each push is popped again, and a heap's pop isn't free
                self.spend(mul(add(*(g[1] for g in pushed)), extra), node.lineno, "every item pushed is popped again, at {} each", extra)
        self.leave(node, rounds, text, costs, once)
        self.block(node.orelse)

    def while_rounds(self, node):
        """(rounds, reason, its costs, what must be reset for it to start over, queue, cost of a pop)"""
        body = ast.Module(node.body, [])
        changes = {}
        for n in ast.walk(body):
            if isinstance(n, ast.Assign):
                for target in n.targets:
                    if isinstance(target, ast.Tuple) and isinstance(n.value, ast.Tuple) and len(target.elts) == len(n.value.elts):
                        for t, v in zip(target.elts, n.value.elts):
                            changes.setdefault(path(t), []).append(v)
                    else:
                        changes.setdefault(path(target), []).append(n.value)
            elif isinstance(n, ast.AugAssign):
                changes.setdefault(path(n.target), []).append(ast.BinOp(n.target, n.op, n.value))
            elif isinstance(n, ast.For):
                changes.setdefault(path(n.target), []).append(n.iter)
        changes.pop(None, None)
        tests = [node.test]
        if isinstance(node.test, ast.Constant):
            tests = [n.test for n in ast.walk(body) if isinstance(n, ast.If) and leaves(n.body)] or tests
        watched = set().union(*(used(t) for t in tests))
        moving = set(changes)

        # Working through a queue, stack or heap
        for name in sorted(watched, key=len):
            if pops_from(body, name) and (self.look(name) or "." in name or name in watched):
                holder = self.look(name)
                heap = any(isinstance(n, ast.Call) and (path(n.func) or "").endswith("heappop") for n in ast.walk(body))
                if pushes_to(body, name):
                    every, what = self.universe(node)
                    marks = {m for n in ast.walk(body) if isinstance(n, ast.Compare) and isinstance(n.ops[0], (ast.In, ast.NotIn)) and (m := path(n.comparators[0])) and MARKS.search(m)}
                    return every, f"this loop handles each {what} once: {{}}", [every], marks or {name}, name, log(every) if heap else ONE
                many = holder.size if holder and holder.size != ONE else self.main
                if holder and holder.kind != "graph" and any(g[0] == name for t in self.tallies for g in t.grown):
                    many = add(*(g[1] for t in self.tallies for g in t.grown if g[0] == name))
                    many = self.main if many == ONE else many
                return many, "this loop takes out each item once in total: {}", [many], {name}, name, log(many) if heap else ONE

        # Halving and doubling
        for name in sorted(moving):
            for value in changes[name]:
                source = self.program.trace(changes, value)
                if isinstance(value, ast.BinOp) and isinstance(value.op, ast.Mod) or any(isinstance(n, ast.BinOp) and isinstance(n.op, ast.Mod) and used(n) & moving and name in used(n) | watched for n in [value]):
                    many = self.look(name).size if self.look(name) else self.main
                    return log(many), "each round at least halves the numbers every two steps: {} rounds", [log(many)], {name}, None, ONE
                if is_halving(source, moving) or is_doubling(source, moving):
                    ends = [self.value(n, quiet=True).size for t in tests for n in ast.walk(t) if isinstance(n, (ast.Name, ast.Call, ast.Attribute))]
                    many = max([*ends, self.look(name).size if self.look(name) else ONE], key=score)
                    many = many if many != ONE else self.main
                    return log(many), "each round halves what's left (or doubles the step): {} rounds", [log(many)], {name}, None, ONE

        # Following links from node to node
        walks = {}
        for name in sorted(moving):
            for value in changes[name]:
                source = self.program.trace(changes, value)
                attrs = {n.attr for n in ast.walk(source) if isinstance(n, ast.Attribute)}
                roots = {(path(n) or "").split(".")[0] for n in ast.walk(source) if isinstance(n, ast.Attribute)}
                if name.split(".")[0] in roots or roots & moving:
                    kind = "height" if attrs & SIDES else "list" if attrs & NEXT else "height" if attrs & KIDS else None
                    if kind and name in watched | {w.split(".")[0] for w in watched}:
                        walks[name] = kind
        if walks and any(pushes_to(body, q) for q in self.queues):
            many, _ = self.universe(node)
            return many, "every node goes on the stack once in total: {}", [many], set(), None, ONE
        if walks:
            sizes = []
            for name, kind in walks.items():
                whole = self.look(name).size if self.look(name) and self.look(name).size != ONE else self.main
                sizes.append(self.height(whole) if kind == "height" else whole)
            many = add(*sizes)
            text = "this loop goes down one branch: {} steps" if "height" in walks.values() else "this loop follows the links to the end: {} steps"
            return many, text, [many], set(walks), None, ONE

        # x = parent[x]
        for name in sorted(moving & watched):
            chased = [path(v.value) for v in changes[name] if isinstance(v, ast.Subscript) and name in used(v.slice)]
            if chased and chased[0] not in watched:
                return self.main, "this loop follows saved links back to the start: {} steps", [self.main], {name}, None, ONE
            if chased:
                return ONE, "following links to the root is close to constant when they're kept short", [], {name}, None, ONE

        # Counting up or down
        steps = {n for n in moving if any(isinstance(v, ast.BinOp) and n in used(v) for v in changes[n])}
        sizes, movers = [], set()
        for test in tests:
            for n in ast.walk(test):
                if isinstance(n, ast.Compare) and any(directly(e) & steps for e in [n.left, *n.comparators]):
                    ends = [n.left, *n.comparators]
                    still = [self.value(e, quiet=True).size for e in ends if not used(e) & steps]
                    still = [s for s in still if s != ONE]
                    own = [self.look(s).size for e in ends for s in directly(e) & steps if self.look(s)]
                    many = max(still or own or [self.main], key=score)
                    squared = any(isinstance(m, ast.BinOp) and (isinstance(m.op, ast.Mult) and used(m.left) & used(m.right) & steps or isinstance(m.op, ast.Pow) and used(m.left) & steps) for e in ends for m in ast.walk(e))
                    sizes.append(power(many, 0.5) if squared else many)
                    movers |= used(n) & steps
        sizes = [s if s != ONE else self.main for s in sizes]
        if sizes:
            many = add(*sizes)
            return many, "this loop moves one step at a time: {} rounds", [many], movers, None, ONE
        for name in sorted(watched):
            if pushes_to(body, name):  # while path[-1] != start: path.append(came_from[path[-1]])
                return self.main, "this loop follows saved links back to the start: {} steps", [self.main], {name}, None, ONE
        if steps:
            return self.main, "this loop moves one step at a time: {} rounds", [self.main], steps - {n for n in steps if n in watched} or steps, None, ONE
        self.rough = True
        return self.main, "it's hard to say how often this loop runs, so this assumes {} times", [self.main], None, None, ONE

    def height(self, whole):
        """The height of a tree of this size, as a size of its own."""
        return tuple(tuple((f"{n}^" if not n.endswith("^") else n, v) for n, v in term) for term in whole)

    def universe(self, node):
        """How many things a queue will ever hold: nodes of a graph or tree, or squares."""
        for n in ast.walk(node):
            if isinstance(n, ast.Subscript) and not isinstance(n.slice, ast.Slice):
                holder = self.value(n.value, quiet=True)
                if holder.kind == "graph":
                    return holder.size, "node"
        for n in ast.walk(node):
            if isinstance(n, ast.Subscript) and isinstance(n.value, ast.Subscript) and isinstance(n.value.value, (ast.Name, ast.Attribute)):
                grid = self.look(path(n.value.value))
                if grid and grid.size != ONE:
                    return mul(grid.size, grid.inside().size), "square"
        for n in ast.walk(node):
            if isinstance(n, ast.Attribute) and n.attr in SIDES | KIDS | NEXT:
                roots = [v.size for v in self.values.values() if v.kind == "node" and v.size != ONE]
                return max(roots, key=score) if roots else self.main, "node"
        for n in ast.walk(node):
            if isinstance(n, ast.For):
                holder = self.value(n.iter, quiet=True)
                if holder.kind == "graph" or holder.item and holder.item.universe:
                    return holder.item.universe or holder.size, "node"
        return self.main, "item"

    # --- Expressions ---

    def value(self, node, quiet=False):
        if quiet:
            self.tallies.append(Tally())
        method = getattr(self, f"of_{type(node).__name__}", None)
        result = method(node) if method else None
        if result is None:
            if not method:
                for child in ast.iter_child_nodes(node):
                    if isinstance(child, ast.expr):
                        self.value(child)
            result = Value()
        if quiet:
            self.tallies.pop()
        return result

    def of_Name(self, node):
        found = self.look(node.id)
        return found or Value(name=node.id)

    def of_Constant(self, node):
        kind = {int: "int", float: "int", str: "str", type(None): "none"}.get(type(node.value))
        return Value(kind, ONE, item=Value(None, ONE))

    def of_Attribute(self, node):
        name = path(node)
        found = name and self.look(name)
        if found:
            return found
        holder = self.value(node.value)
        if node.attr in NEXT | SIDES:
            holder.kind = holder.kind or "node"
            return Value("node", holder.size, name=holder.name)
        if node.attr in KIDS:
            holder.kind = holder.kind or "node"
            return Value("kids", ONE, item=Value("node", holder.size, name=holder.name))
        if name and name.startswith("self."):
            kind = self.program.self_kinds.get((self.owner, node.attr))
            if kind in ("dict", "list") and GRAPH_NAME.match(node.attr):
                self.program.graph_names.add(name)
                kind = "graph"
            return Value(kind, size(name), name=name)
        return Value(None, ONE)

    def of_List(self, node):
        inside, before = self.deeper(), self.building
        self.building = inside
        # Each item once only: twice at every level would double the work for each list inside a list.
        parts = [self.value(item) for item in node.elts]
        self.building = before
        return Value("list", ONE, item=parts[0] if parts else Value(None, ONE))

    def of_Tuple(self, node):
        parts = [self.value(item) for item in node.elts]
        known = [p.universe for p in parts if p.universe]
        return Value("tuple", ONE, item=Value(None, ONE), universe=known[0] if known else self.square(node))

    def square(self, node):
        """(r, c) as a place in a grid the code indexes with those names."""
        for grid, (rows, columns) in self.program.grids(self).items():
            if len(node.elts) == 2 and used(node.elts[0]) & rows and used(node.elts[1]) & columns:
                holder = self.look(grid)
                if holder and holder.size != ONE:
                    return mul(holder.size, holder.inside().size)
        return None

    def of_Set(self, node):
        for item in node.elts:
            self.value(item)
        return Value("set", ONE, item=Value(None, ONE))

    def of_Dict(self, node):
        for item in [*node.keys, *node.values]:
            if item:
                self.value(item)
        return Value("dict", ONE, item=Value(None, ONE))

    def of_JoinedStr(self, node):
        return Value("str", ONE)

    def of_Lambda(self, node):
        return Value("function", ONE)

    def of_IfExp(self, node):
        self.value(node.test)
        a, b = self.value(node.body), self.value(node.orelse)
        return a if score(a.size) >= score(b.size) and a.kind != "none" else b

    def of_BoolOp(self, node):
        found = [self.value(v) for v in node.values]
        return max(found, key=lambda v: (v.kind is not None, score(v.size)))

    def of_NamedExpr(self, node):
        value = self.value(node.value)
        self.store(node.target, value, node.value)
        return value

    def of_UnaryOp(self, node):
        return self.value(node.operand)

    def of_BinOp(self, node):
        a, b = self.value(node.left), self.value(node.right)
        if isinstance(node.op, ast.Mult) and "list" in (a.kind, b.kind) or isinstance(node.op, ast.Mult) and "str" in (a.kind, b.kind):
            row, times = (a, b) if a.kind in ("list", "str") else (b, a)
            total = mul(row.size, self.length(node.right if row is a else node.left, times.size))
            self.spend(total, node.lineno, "this fills {} places", total)
            self.make(total, node.lineno, "this makes {} places", total)
            return Value(row.kind, total, item=row.item)
        if isinstance(node.op, ast.Add) and ("list" in (a.kind, b.kind) or a.kind == b.kind == "str"):
            total = add(a.size, b.size)
            self.spend(total, node.lineno, "joining makes a copy: {}", total)
            self.make(total, node.lineno, "joining makes a copy: {}", total)
            return Value(a.kind if a.kind in ("list", "str") else b.kind, total, item=(a if a.kind else b).item)
        if isinstance(node.op, ast.Pow):
            k = number(node.right)
            if k is not None:
                return Value("int", power(a.size, k))
            if number(node.left):
                return Value("int", exponential(b.size, 2))
        if isinstance(node.op, ast.Mult):
            return Value("int", mul(a.size, b.size))
        if isinstance(node.op, ast.Mod) and number(node.right) is not None:
            return Value("int", ONE)
        both = a.size if isinstance(node.op, ast.Sub) else add(a.size, b.size)
        return Value("int" if a.kind == b.kind == "int" else None, both, universe=a.universe or b.universe)

    def of_Compare(self, node):
        left = self.value(node.left)
        for op, right in zip(node.ops, node.comparators):
            holder = self.value(right)
            if isinstance(op, (ast.In, ast.NotIn)) and holder.kind in LISTS:
                self.spend(holder.size, node.lineno, "looking through a list takes {}", holder.size)
        return Value("bool", ONE, name=left.name and None)

    def of_Subscript(self, node):
        holder = self.value(node.value)
        if isinstance(node.slice, ast.Slice):
            total = self.slice_size(node.slice, holder.size)
            self.spend(total, node.lineno, "slicing copies {} items", total)
            self.make(total, node.lineno, "slicing copies {} items", total)
            return Value(holder.kind if holder.kind in LISTS else "list", total, item=holder.item, name=holder.name)
        self.value(node.slice)
        if holder.kind == "graph":
            around = Value("list", size(f"{holder.name}[]") if holder.name else ONE, name=f"{holder.name}[]")
            around.item = Value(None, ONE, universe=holder.size)
            around.parts = [around.item, Value(None, ONE, universe=holder.size)]
            return around
        if isinstance(node.slice, ast.Tuple):
            return Value(None, ONE)
        return holder.inside()

    def slice_size(self, cut, whole):
        low, high = cut.lower, cut.upper
        if (low is None or number(low) is not None) and high is not None and number(high) is not None and number(high) >= 0:
            return ONE
        if low is not None and isinstance(high, ast.BinOp) and isinstance(high.op, ast.Add) and ast.dump(high.left) == ast.dump(low):
            return self.value(high.right, quiet=True).size  # nums[i:i + k]
        return whole

    def comprehension(self, node, element):
        outer = dict(self.values)
        building = self.building
        total = ONE
        first = self.value(node.generators[0].iter)  # worked out once, before it starts
        self.tallies.append(Tally())
        self.building = None  # a second `for` only makes this one longer
        for i, part in enumerate(node.generators):
            source = self.value(part.iter) if i else first
            total = mul(total, source.size)
            self.bind(part.target, source)
            for test in part.ifs:
                self.value(test)
        item = self.value_as(building and f"{building}[]", element) if self.builds(element) else self.value(element)
        self.building = building
        inner = self.tallies.pop()
        reason = (node.lineno, "this goes through {} items", (total,))
        self.tally.spend(total, [reason])
        for cost, worst, reasons in inner.time:
            self.tally.spend(mul(total, cost), [reason, *reasons], mul(total, worst))
        self.tally.once += inner.once
        for name in list(self.values):
            if name not in outer:
                del self.values[name]
        self.values.update(outer)
        return total, item

    def of_ListComp(self, node):
        total, item = self.comprehension(node, node.elt)
        room = mul(total, item.size) if item.kind in ("list", "str", "dict", "set") else total
        self.make(room, node.lineno, "this makes {} items", room)
        return Value("list", total, item=item)

    def of_SetComp(self, node):
        result = self.of_ListComp(node)
        result.kind = "set"
        return result

    def of_GeneratorExp(self, node):
        total, item = self.comprehension(node, node.elt)
        return Value("iter", total, item=item)

    def of_DictComp(self, node):
        total, item = self.comprehension(node, node.value)
        room = mul(total, item.size) if item.kind in ("list", "dict", "set") else total
        self.make(room, node.lineno, "this makes {} items", room)
        return Value("dict", total, item=item)

    # --- Calls ---

    def of_Call(self, node):
        name = path(node.func)
        method = isinstance(node.func, ast.Attribute)
        short = node.func.attr if method else name or ""
        target = self.program.find(self, node)
        if target:
            if method and isinstance(node.func.value, ast.Call):
                self.value(node.func.value)  # Bag([1, 2]).total() makes the bag first
            return self.call(node, *target)
        if name in self.program.classes:
            return self.construct(node, name)

        if method and short not in ("heappush", "heappop", "heapify"):
            holder = self.value(node.func.value)
            result = self.on_method(node, short, holder, path(node.func.value))
            if result is not None:
                return result
        # sum(range(10)) isn't data, whatever it's a part of.
        building = self.building if short in MADE or short in LAZY or short == "range" else None
        values = [self.value_as(building, a) for a in node.args]
        for keyword in node.keywords:
            self.value(keyword.value)
        first = values[0] if values else Value()
        line = node.lineno

        if short == "range":
            ends = [v.size for v in values[:2]][::-1]  # the end matters more than the start
            if building and node.args and all(number(a) is not None for a in node.args):
                ends = [self.length(node.args[min(1, len(node.args) - 1)], ONE)]
            return Value("iter", max(ends, key=score) if ends else ONE, item=Value("int", max(ends, key=score) if ends else ONE))
        if short == "len":
            return Value("int", first.size)
        if short in ("int", "abs", "round", "float", "floor", "ceil"):
            return Value("int", first.size)
        if short in ("sqrt", "isqrt"):
            return Value("int", power(first.size, 0.5))
        if short in ("log", "log2", "bit_length"):
            return Value("int", log(first.size))
        if short in LAZY:
            source = values[-1] if short in ("map", "filter") and values else first
            result = Value("iter", source.size, item=source.inside())
            if short == "enumerate":
                result.parts = [Value("int", source.size, universe=source.size), source.inside()]
            elif short == "zip":
                result.parts = [v.inside() for v in values]
            return result
        if short in ("min", "max") and len(node.args) > 1:
            return Value("int", max((v.size for v in values), key=score))
        if short == "sorted":
            cost = mul(first.size, log(first.size))
            self.spend(cost, line, "sorting takes {}", cost)
            self.make(first.size, line, "sorted() makes a new list: {}", first.size)
            return Value("list", first.size, item=first.inside())
        if short in WHOLE:
            if first.kind != "iter" or short in MADE:
                self.spend(first.size, line, f"{short}() goes through {{}} items", first.size)
            if short in MADE:
                if first.size != ONE and short != "defaultdict":
                    self.make(first.size, line, f"{short}() makes a copy: {{}}", first.size)
                many = ONE if short == "defaultdict" or not node.args else first.size
                return Value(MADE[short], many, item=first.item if node.args and short != "defaultdict" else Value(None, ONE))
            if short == "max" and first.name and first.kind in (None, "list") and first.size == size(first.name):
                return Value("int", size(f"max({first.name})"))
            return Value("int", ONE)
        if short in ("heappush", "heappop", "heappushpop", "heapreplace"):
            many = self.heap_size(path(node.args[0]) if node.args else None, first)
            self.spend(log(many), line, f"{short} takes {{}}", log(many))
            if short == "heappush" and node.args:
                key = values[1] if len(values) > 1 else Value()
                self.grow(path(node.args[0]), ONE, line, next((g for g in reversed(self.guards) if g), None))
            return Value(None, ONE, universe=first.inside().universe)
        if short == "heapify":
            self.spend(first.size, line, "heapify goes through {} items", first.size)
            return Value()
        if short in ("bisect", "bisect_left", "bisect_right"):
            self.spend(log(first.size), line, "a binary search takes {}", log(first.size))
            return Value("int", first.size)
        if short == "permutations":
            return Value("iter", exponential(first.size, FACTORIAL), item=Value("list", first.size))
        if short in ("combinations", "product", "powerset"):
            return Value("iter", exponential(first.size, 2), item=Value("list", first.size))
        if short in ("copy", "deepcopy"):
            self.spend(first.size, line, "copying takes {}", first.size)
            self.make(first.size, line, "this makes a copy: {}", first.size)
            return first
        return Value()

    def heap_size(self, name, holder):
        if holder.size != ONE:
            return holder.size
        if name in self.queues or self.loops:
            for loop in reversed(self.loops):
                if loop.rounds != ONE:
                    return loop.rounds
        return self.main

    def on_method(self, node, method, holder, name):
        values = [self.value(a) for a in node.args]
        for keyword in node.keywords:
            self.value(keyword.value)
        first = values[0] if values else Value()
        line = node.lineno
        guard = next((g for g in reversed(self.guards) if g), None)
        if method in ("append", "appendleft", "add", "put") and name:
            cap = guard or (first.universe if method == "add" else None)
            self.grow(name, self.kept(first, node.args[0] if node.args else None), line, cap)
            if holder.item is not None and holder.item.universe is None and first.universe:
                holder.item.universe = first.universe
            if first.kind == "node" and holder.item is not None:
                holder.item = first
            return Value()
        if method in ("append", "add") and not name:  # graph[a].append(b)
            whole, room = node.func.value, ONE
            while isinstance(whole, (ast.Subscript, ast.Call)):
                if isinstance(whole, ast.Subscript):
                    key = self.value(whole.slice, quiet=True)
                    room = add(room, key.size if key.kind in ("str", "list") else ONE)
                whole = whole.value if isinstance(whole, ast.Subscript) else whole.func
            self.grow(path(whole), room, line)
            return Value()
        if method in ("pop", "popleft"):
            if method == "pop" and node.args and holder.kind in ("list", None) and number(node.args[0]) == 0:
                self.spend(self.whole(holder), line, "pop(0) moves every other item along: {}", self.whole(holder))
            return holder.inside()
        if method == "insert":
            self.spend(self.whole(holder), line, "insert moves the later items along: {}", self.whole(holder))
            self.grow(name, ONE, line)
            return Value()
        if method == "sort":
            cost = mul(holder.size, log(holder.size))
            self.spend(cost, line, "sorting takes {}", cost)
            self.make(holder.size, line, "Python's sort needs working room: {}", holder.size)
            return Value()
        if method in ("items", "keys", "values"):
            result = Value("iter", holder.size, item=Value(None, ONE, universe=holder.size if holder.kind == "graph" else holder.inside().universe))
            if holder.kind == "graph":
                around = self.of_Subscript(ast.Subscript(node.func.value, ast.Constant(0), ast.Load()))
                result.parts = [Value(None, ONE, universe=holder.size), around]
                if method == "values":
                    result.item = around
            elif method == "values":
                result.item = holder.inside()
            elif holder.item is not None:
                result.parts = [Value(None, ONE, universe=holder.item.universe), holder.inside()]
            return result
        if method in ("get", "setdefault"):
            if method == "setdefault" and name:
                self.grow(name, ONE, line, first.universe)
            if holder.kind == "graph":
                return self.of_Subscript(ast.Subscript(node.func.value, ast.Constant(0), ast.Load()))
            return holder.inside()
        if method == "join":
            self.spend(first.size, line, "join goes through {} items", first.size)
            self.make(first.size, line, "join makes a new string: {}", first.size)
            return Value("str", first.size)
        if method in WHOLE_METHODS and (holder.kind in ("list", "str", "deque", "set", "dict") or holder.kind is None and holder.size != ONE):
            if method in ("remove", "discard") and holder.kind in ("set", "dict"):
                return Value()
            total = add(holder.size, first.size) if method in ("extend", "update", "union") else holder.size
            self.spend(total, line, f"{method}() goes through {{}} items", total)
            if method in ("split", "copy", "replace", "lower", "upper", "strip", "union"):
                self.make(holder.size, line, f"{method}() makes a copy: {{}}", holder.size)
                return Value("list" if method == "split" else holder.kind, holder.size, item=holder.item, name=holder.name)
            if method in ("extend", "update"):
                self.grow(name, first.size, line)
            return Value()
        return None

    def whole(self, holder):
        return holder.size if holder.size != ONE else self.main

    def construct(self, node, name):
        cls = self.program.classes[name]
        start = next((n for n in cls.body if isinstance(n, ast.FunctionDef) and n.name == "__init__"), None)
        params = [a.arg for a in start.args.args[1:]] if start else []
        values = [self.build(params[i] if i < len(params) else None, a) for i, a in enumerate(node.args)]
        big = [v for v in values if v.size != ONE and v.kind in ("node", None, "none") and not (v.name or "").endswith("[]")]
        linked = any(isinstance(n, ast.Attribute) and n.attr in NEXT | SIDES | KIDS for n in ast.walk(cls))
        if linked and self.loops:
            self.grow(f"new {name}", ONE, node.lineno)
        if linked:
            return Value("node", max((v.size for v in big), key=score) if big else ONE)
        return Value("object", ONE, name=None)

    def call(self, node, function, owner, reader):
        """A call to one of the program's own functions."""
        spec = function.args
        params = [a.arg for a in spec.args]
        if owner and params:
            params = params[1:]
        args = [self.build(params[i] if i < len(params) else None, a) for i, a in enumerate(node.args)]
        named = {k.arg: self.build(k.arg, k.value) for k in node.keywords}
        if self.program.is_busy(function):
            busy = self.program.busy[id(function)]
            if function is busy.function and self.within(busy) and not busy.read:
                busy.selfcalls.append(node)
            first = args[0] if args else Value()
            if self.gives_number(function):
                return Value("int", ONE)
            return Value(first.kind, first.size, item=first.item, name=first.name)
        given = dict(zip(params, args)) | named
        sources = dict(zip(params, node.args)) | {k.arg: k.value for k in node.keywords}
        summary = self.program.summarise(function, owner, reader, given)
        sizes = {}
        for param in params:
            value = given.get(param)
            if value is None:
                sizes[param] = sizes[f"{param}[]"] = ONE
                continue
            if self.top and (self.is_input(sources[param]) or value.sample):
                continue  # written out by hand: it stands for input of any size
            sizes[param] = value.size
            sizes[f"{param}[]"] = value.inside().size
            sizes[f"{param}^"] = self.height(value.size)
        turn = lambda cost: replace(cost, sizes)
        swap = lambda reasons: [(l, t, tuple(turn(c) if isinstance(c, tuple) else c for c in cs)) for l, t, cs in reasons]
        time, worst, space = turn(summary.time), turn(summary.worst), turn(summary.space)
        self.rough = self.rough or summary.rough
        head = (node.lineno, f"{function.name}() takes {{}}", (time,))
        reasons = [head, *swap(summary.why_time)]
        if summary.sweeps and self.loops:
            self.remember(reasons, node)
            self.tally.once.append((None, time, worst, reasons))
        elif time != ONE or worst != ONE:
            self.tally.spend(time, reasons, worst)
        if space != ONE:
            self.tally.space.append((space, turn(summary.tight), [(node.lineno, f"{function.name}() uses {{}}", (space,)), *swap(summary.why_space)]))
        back = summary.returned or Value()
        return Value(back.kind, turn(back.size), item=back.item)

    @staticmethod
    def gives_number(function):
        """Its simplest case returns a number or True, so the others do too."""
        return any(isinstance(n, ast.Return) and isinstance(n.value, ast.Constant) and n.value.value is not None and not isinstance(n.value.value, str) for n in ast.walk(function))

    def within(self, busy):
        reader = self
        while reader:
            if reader is busy:
                return True
            reader = reader.outer
        return False

    # --- The answer ---

    def finish(self):
        """(time, worst time, space, reasons for each), before recursion is counted."""
        tally = self.tallies[0]
        for _, cost, worst, reasons in tally.once:
            tally.spend(cost, reasons, worst)
        tally.once = []
        time, worst = tally.total()
        kept = []
        for name, cost, _, reasons, _ in tally.grown:
            if (name or "").startswith("self.") and cost == ONE:
                cost = size(name)  # one more each time it's called
            kept.append((cost, cost, reasons))
        space = add(ONE, *(c for c, _, _ in tally.space), *(c for c, _, _ in kept))
        self.tight = add(ONE, *(w for _, w, _ in tally.space), *(w for _, w, _ in kept))
        why_time = self.pick(tally.time, time) if tally.time else []
        why_space = self.pick([*tally.space, *kept], space) if tally.space or kept else []
        return time, worst, space, why_time, why_space


class Program:
    def __init__(self, tree):
        self.tree = tree
        self.functions = {n.name: n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))}
        self.classes = {n.name: n for n in ast.walk(tree) if isinstance(n, ast.ClassDef)}
        self.methods = {}  # method name -> (function, class name)
        for name, cls in self.classes.items():
            for n in cls.body:
                if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    self.methods.setdefault(n.name, (n, name))
        self.self_kinds = {}
        for name, cls in self.classes.items():
            for n in ast.walk(cls):
                if isinstance(n, ast.Assign) and isinstance(n.targets[0], ast.Attribute):
                    kind = {ast.List: "list", ast.Dict: "dict", ast.Set: "set", ast.ListComp: "list"}.get(type(n.value))
                    if isinstance(n.value, ast.Call):
                        kind = MADE.get((path(n.value.func) or "").split(".")[-1])
                    if kind:
                        self.self_kinds[name, n.targets[0].attr] = kind
        self.busy = {}
        self.done = {}
        self.graph_names = set()
        self.main = Reader(self, {})
        self._grids = {}

    def is_busy(self, function):
        return id(function) in self.busy

    def find(self, reader, node):
        """The program's own function that a call refers to, if it is one."""
        func = node.func
        if isinstance(func, ast.Name):
            at = reader
            while at:
                if func.id in at.local:
                    return at.local[func.id], None, at
                if at.function is not None and at.function.name == func.id and not at.owner:
                    return at.function, None, at.outer
                at = at.outer
            if func.id in self.functions:
                return self.functions[func.id], None, self.main
        elif isinstance(func, ast.Attribute) and func.attr in self.methods:
            holder = path(func.value)
            if holder and holder.startswith("self.") and any(holder == f"self.{attr}" for _, attr in self.self_kinds):
                return None
            known = reader.look(holder) if holder else None
            if holder == "self" or not known or known.kind in (None, "object", "node"):
                function, owner = self.methods[func.attr]
                return function, owner, self.main
        return None

    def assigns(self, reader, name):
        scope = reader.function or self.tree
        found = [n.value for n in ast.walk(scope) if isinstance(n, ast.Assign) and path(n.targets[0]) == name]
        return found[-1] if found else None

    def trace(self, changes, value):
        """Follow `lo = mid + 1` back to what mid was set to, and so on."""
        found, waiting, seen = [value], [value], set()
        while waiting:
            for name in used(waiting.pop()) & set(changes) - seen:
                seen.add(name)
                found += changes[name]
                waiting += changes[name]
        return ast.Tuple(found, ast.Load())

    def grids(self, reader):
        """grid -> (names used as its rows, names used as its columns)"""
        scope = reader.function or self.tree
        if id(scope) not in self._grids:
            found = {}
            for n in ast.walk(scope):
                if isinstance(n, ast.Subscript) and isinstance(n.value, ast.Subscript) and path(n.value.value):
                    rows, columns = found.setdefault(path(n.value.value), (set(), set()))
                    rows |= used(n.value.slice)
                    columns |= used(n.slice)
            self._grids[id(scope)] = found
        return self._grids[id(scope)]

    # --- Functions ---

    def summarise(self, function, owner=None, outer=None, given=None):
        if id(function) in self.done:
            return self.done[id(function)]
        params = [a.arg for a in [*function.args.args, *function.args.kwonlyargs]]
        if owner and params:
            params = params[1:]
        values = {}
        for param in params:
            seen = (given or {}).get(param)
            kind = (seen.kind if seen else None) or self.param_kind(function, param)
            if seen and seen.kind == "str" and self.param_kind(function, param) is None:
                kind = None  # a name such as "A", not text to work through
            values[param] = Value(kind, size(param), name=param, universe=seen.universe if seen else None)
            if kind == "graph":
                values[param].item = None
        main = next((size(p) for p in params if values[p].kind not in ("int", "set", "function")), None)
        if not any(values[p].kind in ("list", "str", "node", "graph", "dict", "deque") for p in params):
            # It may work on something from outside instead.
            around = [v for name in sorted(used(function)) if name not in params and outer and (v := outer.look(name))]
            around = [v.size for v in around if v.size != ONE and v.kind in ("list", "graph", "dict", "node", "str")]
            main = around[0] if around else main
        main = main or (size(params[0]) if params else outer.main if outer else size("n"))
        reader = Reader(self, values, function, owner, outer, main)
        reader.top = function.name == "main" and not params and not owner  # the main program, in a function
        self.busy[id(function)] = reader
        reader.block(function.body)
        reader.read = True
        time, worst, space, why_time, why_space = reader.finish()
        back = reader.returned
        if back and back.kind in ("node", "none", None) and back.size == ONE:
            new = [g[1] for g in reader.tallies[0].grown if (g[0] or "").startswith("new ")]
            if new:
                reader.returned = Value("node", add(*new))
        elif back and back.name and any(g[0] == back.name for g in reader.tallies[0].grown):
            back.size = add(back.size, *(g[1] for g in reader.tallies[0].grown if g[0] == back.name))
        if reader.selfcalls:
            result = Recursion(self, reader, time, worst, space, why_time, why_space).solve()
        else:
            result = Summary(time, worst, space, reader.returned, why_time, why_space, self.sweeps(reader), reader.rough, reader.tight)
        # Busy until now: solving can come across a call to itself, as in `if f(n - 1) > 3`.
        del self.busy[id(function)]
        self.done[id(function)] = result
        return result

    def sweeps(self, reader):
        """Marks things as done in a collection that outlives it, so that calling it
        for everything in turn costs no more than one full pass."""
        for n in ast.walk(reader.function):
            if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr == "add":
                name = path(n.func.value)
                if name and MARKS.search(name) and name not in assigned(reader.function):
                    return True
        return False

    def param_kind(self, function, param):
        """What a parameter must be, going by its type hint, its use and its name."""
        for a in function.args.args:
            if a.arg == param and a.annotation is not None:
                text = ast.unparse(a.annotation).lower()
                for word, kind in (("dict", "dict"), ("set", "set"), ("list", "list"), ("str", "str"), ("int", "int"), ("node", "node")):
                    if word in text:
                        return "graph" if GRAPH_NAME.match(param) else kind
        if GRAPH_NAME.match(param) and not any(
            isinstance(n, ast.Subscript) and isinstance(n.value, ast.Subscript) and path(n.value.value) == param for n in ast.walk(function)
        ):
            return "graph"
        for n in ast.walk(function):
            if isinstance(n, ast.Attribute) and path(n.value) == param:
                if n.attr in NEXT | SIDES | KIDS:
                    return "node"
                if n.attr == "add":
                    return "set"
                if n.attr in ("items", "keys", "values", "get", "setdefault"):
                    return "dict"
                if n.attr in ("append", "sort", "insert", "extend", "pop"):
                    return "list"
                if n.attr in ("popleft", "appendleft"):
                    return "deque"
                if n.attr in ("lower", "upper", "split", "isalpha", "strip"):
                    return "str"
            if isinstance(n, ast.Call) and path(n.func) == "range" and any(param in counted(a) for a in n.args):
                return "int"
        if re.search(r"visited|seen|memo|cache|(^|_)(set|dict|map)$", param):
            return "set"
        for n in ast.walk(function):
            if isinstance(n, ast.Call) and path(n.func) == "len" and n.args and path(n.args[0]) == param:
                return "list"
            if isinstance(n, (ast.For, ast.comprehension)) and path(n.iter) == param:
                return "list"
            if isinstance(n, ast.Subscript) and path(n.value) == param:
                return "list"
            if isinstance(n, ast.Compare) and isinstance(n.ops[0], (ast.In, ast.NotIn)) and path(n.comparators[0]) == param:
                return "list"
        return None


class Recursion:
    """Works out what a function that calls itself costs in total."""

    def __init__(self, program, reader, time, worst, space, why_time, why_space):
        self.program, self.reader, self.function = program, reader, reader.function
        self.time, self.worst, self.space = time, worst, space
        self.why_time, self.why_space = why_time, why_space
        self.calls = [n for n in ast.walk(self.function) if isinstance(n, ast.Call) and self.is_self(n)]
        self.params = [a.arg for a in self.function.args.args]
        if reader.owner:
            self.params = self.params[1:]
        self.defs = {}
        for n in ast.walk(self.function):
            if isinstance(n, ast.Assign):
                for target in n.targets:
                    if isinstance(target, ast.Tuple) and isinstance(n.value, ast.Tuple) and len(n.value.elts) == len(target.elts):
                        for t, v in zip(target.elts, n.value.elts):
                            self.defs[path(t)] = v
                    elif isinstance(target, ast.Tuple):
                        for t in target.elts:
                            self.defs[path(t)] = n.value
                    else:
                        self.defs[path(target)] = n.value
        self.loop_of = {}
        for n in ast.walk(self.function):
            if isinstance(n, (ast.For, ast.comprehension, ast.While)):
                inside = n.body if isinstance(n, (ast.For, ast.While)) else []
                for statement in inside:
                    for m in ast.walk(statement):
                        self.loop_of[id(m)] = n
            if isinstance(n, (ast.ListComp, ast.GeneratorExp, ast.SetComp)):
                for m in ast.walk(n.elt):
                    self.loop_of[id(m)] = n.generators[0]

    def is_self(self, node):
        func = node.func
        if isinstance(func, ast.Name):
            return func.id == self.function.name
        found = self.program.find(self.reader, node)
        return bool(found) and found[0] is self.function

    # --- How each call changes its arguments ---

    def changes(self, call):
        given = dict(zip(self.params, call.args)) | {k.arg: k.value for k in call.keywords}
        return {p: self.change(p, a, call) for p, a in given.items()}

    def change(self, param, arg, call, depth=0):
        if path(arg) == param:
            return "same"
        if isinstance(arg, ast.Attribute):
            if arg.attr in SIDES:
                return "side"
            if arg.attr in NEXT:
                return "next"
        if isinstance(arg, ast.Name):
            loop = self.loop_of.get(id(call))
            if isinstance(loop, (ast.For, ast.comprehension)) and arg.id in used(loop.target):
                source = self.reader.value(loop.iter, quiet=True)
                if isinstance(loop.iter, ast.Attribute) and loop.iter.attr in KIDS or source.kind == "kids" or any(isinstance(n, ast.Attribute) and n.attr in KIDS for n in ast.walk(loop.iter)):
                    return "kid"
                if source.inside().universe or getattr(source, "parts", None) and any(p.universe for p in source.parts):
                    return "neighbour"
                if any(isinstance(n, ast.Subscript) for n in ast.walk(loop.iter)):
                    return "neighbour"
                return "beyond" if param in used(loop.iter) else "choice"
            if arg.id in self.defs and depth < 3 and arg.id not in self.params:
                return self.change(param, self.defs[arg.id], call, depth + 1)
            return "other"
        if isinstance(arg, (ast.ListComp, ast.GeneratorExp)):
            return "part"
        if isinstance(arg, ast.Subscript) and isinstance(arg.slice, ast.Slice):
            ends = [e for e in (arg.slice.lower, arg.slice.upper) if e is not None]
            if any(self.halved(e) for e in ends):
                return "half"
            return "less" if all(number(e) is not None for e in ends) or not ends else "removed" if self.loop_of.get(id(call)) else "part"
        if isinstance(arg, ast.Subscript) and param in used(arg.slice):
            return "chase"  # find(parent[x])
        if isinstance(arg, ast.BinOp):
            if isinstance(arg.op, ast.Mod):
                return "remainder"
            if isinstance(arg.op, (ast.FloorDiv, ast.Div, ast.RShift)):
                return "half"
            if self.halved(arg):
                return "half"
            if any(isinstance(n, ast.Subscript) and isinstance(n.slice, ast.Slice) for n in ast.walk(arg)):
                return "removed"
            if param in used(arg):
                return "more" if isinstance(arg.op, ast.Add) else "less"
            inner = used(arg)
            loop = self.loop_of.get(id(call))
            if isinstance(loop, (ast.For, ast.comprehension)) and inner & used(loop.target):
                return "beyond" if param in used(loop.iter) else "choice"
            if any(name in self.defs for name in inner - set(self.params)):
                return "part"
            return "less"
        if self.halved(arg):
            return "half"
        return "other"

    def halved(self, node, depth=0):
        if is_halving(node):
            return True
        return depth < 3 and any(isinstance(n, ast.Name) and n.id in self.defs and n.id not in self.params and self.halved(self.defs[n.id], depth + 1) for n in ast.walk(node))

    # --- How many calls one call can lead to ---

    def count(self, statements):
        """The most calls to itself on any one way through."""
        total = 0
        for i, s in enumerate(statements):
            if isinstance(s, ast.If):
                test, a, b = self.within(s.test), self.count(s.body), self.count(s.orelse)
                rest = self.count(statements[i + 1:])
                if leaves(s.body) and leaves(s.orelse):
                    return total + test + max(a, b)
                if leaves(s.body):
                    return total + test + max(a, b + rest)
                if leaves(s.orelse):
                    return total + test + max(b, a + rest)
                total += test + max(a, b)
            elif isinstance(s, (ast.FunctionDef, ast.ClassDef)):
                continue
            elif isinstance(s, (ast.For, ast.While, ast.With, ast.Try)):
                total += self.count(s.body)
            else:
                total += self.within(s)
        return total

    def within(self, node):
        if isinstance(node, ast.IfExp):
            return self.within(node.test) + max(self.within(node.body), self.within(node.orelse))
        own = 1 if isinstance(node, ast.Call) and self.is_self(node) else 0
        return own + sum(self.within(child) for child in ast.iter_child_nodes(node))

    def bound(self, param):
        """How far a counter goes: `if i == len(nums): return` says len(nums)."""
        for n in ast.walk(self.function):
            if isinstance(n, ast.Compare) and len(n.comparators) == 1 and not isinstance(n.ops[0], (ast.In, ast.NotIn, ast.Is, ast.IsNot)):
                for a, b in ((n.left, n.comparators[0]), (n.comparators[0], n.left)):
                    if param in used(a) and param not in used(b):
                        other = self.reader.value(b, quiet=True).size
                        if other != ONE:
                            return other
        for n in ast.walk(self.function):  # for i in range(start, len(nums))
            if isinstance(n, ast.For) and isinstance(n.iter, ast.Call) and path(n.iter.func) == "range" and len(n.iter.args) >= 2 and param in used(n.iter.args[0]):
                other = self.reader.value(n.iter.args[1], quiet=True).size
                if other != ONE:
                    return other
        # Or the counter picks from a list
        for n in ast.walk(self.function):
            if isinstance(n, ast.Subscript) and param in used(n.slice):
                holder = self.reader.value(n.value, quiet=True)
                if holder.size != ONE and holder.kind not in ("dict", "set"):
                    return holder.size
        return size(param)

    def remembered(self):
        for d in self.function.decorator_list:
            if "cache" in ast.unparse(d):
                return True
        stores = {path(n.value) for n in ast.walk(self.function) if isinstance(n, ast.Subscript) and isinstance(n.ctx, ast.Store)}
        stores |= {(path(n.value.value)) for n in ast.walk(self.function) if isinstance(n, ast.Subscript) and isinstance(n.ctx, ast.Store) and isinstance(n.value, ast.Subscript)}
        stores.discard(None)
        for n in ast.walk(self.function):
            if isinstance(n, ast.If) and used(n.test) & stores:
                for m in n.body:
                    if isinstance(m, ast.Return) and m.value is not None and used(m.value) & stores and any(isinstance(k, ast.Subscript) for k in ast.walk(m.value)):
                        return True
        return False

    # --- Putting it together ---

    def solve(self):
        name, line = self.function.name, self.calls[0].lineno
        kinds = [self.changes(c) for c in self.calls]
        flat = {k for change in kinds for k in change.values()}
        times = max(1, self.count(self.function.body))
        in_loop = any(self.loop_of.get(id(c)) for c in self.calls)
        local, whole = self.time, None
        main = self.reader.main
        moving = [p for p in self.params if any(c.get(p) not in (None, "same", "other") for c in kinds)]
        tally = self.reader.tallies[0]
        made = add(ONE, *(c for c, _, _ in tally.space))
        backs_up = {g[0] for g in tally.grown if g[0] and pops_from(self.function, g[0])}
        mine = assigned(self.function)
        grown = [(g[1], g[0]) for g in tally.grown]
        rough = self.reader.rough

        def answer(time, calls, depth, text, *costs, worst=None, worst_depth=None, per_level=False, sweeps=False, rough_=False):
            space = [depth]
            why_space = [[(line, f"up to {{}} calls to {name}() wait on the stack at once", (depth,))]]
            space.append(mul(depth, made) if per_level else made)
            why_space.append(self.why_space)
            for cost, holder in grown:
                if holder in mine:
                    many = cost
                elif holder in backs_up:
                    many = mul(cost, depth)
                else:  # kept from one call to the next, such as a list of answers
                    many = mul(calls, self.copies() if self.copies() != ONE else cost)
                space.append(many)
                why_space.append([(g[3][0]) for g in tally.grown if g[0] == holder][:1])
            total = add(ONE, *space)
            best = max(range(len(space)), key=lambda i: score(space[i]))
            why = [(line, text, costs)]
            if local != ONE and self.why_time:
                why += self.why_time[-2:]
            tight = add(total, worst_depth) if worst_depth else total
            return Summary(time, worst or time, total, self.reader.returned, why, why_space[best], sweeps, rough or rough_, tight)

        if self.remembered():
            states = mul(*(self.bound(p) for p in moving)) if moving else main
            time = mul(states, local)
            return answer(time, states, self.deepest(moving) or main, f"{name}() remembers its answers, so it only works out {{}} of them", states)

        if "neighbour" in flat:
            every, _ = self.reader.universe(self.function)
            return answer(mul(every, local), every, every, f"{name}() visits each node once: {{}}", every, sweeps=True)

        if self.floods(kinds):
            every, _ = self.reader.universe(self.function)
            return answer(mul(every, local), every, every, f"{name}() spreads to each square once: {{}}", every, sweeps=True)

        if "kid" in flat or "side" in flat:
            tree = self.tree_size()
            tall = self.reader.height(tree)
            if "kid" in flat or times >= 2:
                time = tree if local == ONE else mul(tree, tall) if score(local) <= score(tree) + 0.01 and names(local) == names(tree) else mul(tree, local)
                return answer(time, tree, tall, f"{name}() visits every node: {{}}", tree, per_level=True)
            return answer(mul(tall, local) if local != tall else tall, tall, tall, f"{name}() goes down one branch: {{}} calls", tall)

        if "next" in flat:
            every = self.tree_size()
            many = mul(every, local) if times < 2 else mul(exponential(every, 2), local)
            return answer(many, every, every, f"{name}() follows the links to the end: {{}} calls", every)

        if "chase" in flat:
            return answer(ONE, ONE, ONE, "following links to the root is close to constant when they're kept short")

        if "remainder" in flat:
            return answer(mul(log(main), local), log(main), log(main), f"each call at least halves the numbers every two steps: {{}} calls", log(main))

        if "part" in flat:
            whole = self.split_size(kinds)
            if times >= 2:
                usual, bad = mul(whole, log(whole)), power(whole, 2)
                return answer(usual, whole, log(whole), f"{name}() splits the items in two and does the same to each part: {{}} if the parts are even", usual, worst=bad, worst_depth=whole)
            return answer(whole, log(whole), log(whole), f"{name}() keeps one part each time: {{}} on average", whole, worst=power(whole, 2), worst_depth=whole)

        if "half" in flat:
            whole = self.split_size(kinds)
            time = self.master(times, whole, local)
            text = f"{name}() calls itself {'once' if times == 1 else 'twice' if times == 2 else f'{times} times'} on half the problem: {{}}"
            return answer(time, whole if times > 1 else log(whole), log(whole), text, time)

        # One step smaller each time
        depth = self.deepest(moving) or main
        if in_loop and "beyond" in flat:
            depth = size(names(depth)[0])  # how deep it goes, by whichever runs out
        if in_loop and (flat & {"beyond", "choice", "removed", "more", "less"} or flat <= {"same", "other"}):
            output = self.copies()
            keep = output if output != ONE else ONE
            if "beyond" in flat:
                every = exponential(depth, 2)
                return answer(mul(every, keep), every, depth, f"{name}() tries each item both in and out: {{}} ways", every)
            shrinking = any(isinstance(n, ast.For) and isinstance(n.iter, ast.Call) and path(n.iter.func) == "range" and used(n.iter) & set(self.params) for n in ast.walk(self.function))
            if "removed" in flat or shrinking or self.uses_each_once():
                every = exponential(depth, FACTORIAL)
                return answer(mul(every, keep), every, depth, f"{name}() tries every order: {{}} ways", every)
            every = exponential(depth, 2)
            return answer(mul(every, keep), every, depth, f"{name}() tries every choice again at each step: {{}} calls or more", every, rough_=True)
        if times >= 2:
            every = exponential(depth, times)
            keep = self.copies()
            return answer(mul(every, keep), every, depth, f"{name}() calls itself {'twice' if times == 2 else f'{times} times'} each time: {{}} calls", every)
        return answer(mul(depth, local), depth, depth, f"{name}() calls itself {{}} times, one step smaller each time", depth, per_level=True)

    def deepest(self, moving):
        found = [self.bound(p) for p in moving]
        if not found:  # nothing counts, so look for `if len(path) == len(nums)`
            found = [b for p in self.params if (b := self.bound(p)) != size(p)][:1]
        found = [f for f in found if f != ONE]
        return add(*found) if found else None

    def split_size(self, kinds):
        moving = [p for p in self.params if any(c.get(p) in ("half", "part") for c in kinds)]
        for param in reversed(moving):
            if self.reader.values[param].kind in LISTS:
                return size(param)
        return size(moving[-1]) if moving else self.reader.main

    def tree_size(self):
        for p in self.params:
            if self.reader.values[p].kind == "node":
                return size(p)
        return self.reader.main

    def floods(self, kinds):
        both = [p for p in self.params if {"more", "less"} <= {c.get(p) for c in kinds}]
        if both and any(isinstance(n, ast.Subscript) and isinstance(n.value, ast.Subscript) for n in ast.walk(self.function)):
            return True
        # for dr, dc in directions: fill(r + dr, c + dc)
        shifted = [p for p in self.params if any(c.get(p) == "more" for c in kinds)]
        return len(shifted) >= 2 and any(isinstance(self.loop_of.get(id(c)), ast.For) and self.reader.value(self.loop_of[id(c)].iter, quiet=True).size == ONE for c in self.calls)

    def uses_each_once(self):
        return any(
            isinstance(n, ast.If) and any(isinstance(m, ast.Compare) and isinstance(m.ops[0], (ast.In, ast.NotIn)) for m in ast.walk(n.test))
            for n in ast.walk(self.function)
        ) or any(isinstance(n, ast.If) and isinstance(n.test, (ast.Call, ast.Subscript, ast.UnaryOp)) for n in ast.walk(self.function))

    def copies(self):
        """The size of each answer it saves, as in `out.append(chosen[:])`."""
        for n in ast.walk(self.function):
            if isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr in ("append", "add") and n.args:
                arg = n.args[0]
                copied = isinstance(arg, ast.Subscript) and isinstance(arg.slice, ast.Slice)
                copied = copied or isinstance(arg, ast.Call) and (path(arg.func) or getattr(arg.func, "attr", "")).split(".")[-1] in ("list", "tuple", "copy", "join")
                if copied:
                    long = self.deepest([p for p in self.params if self.reader.values[p].kind not in ("list", "set", "dict")]) or self.reader.main
                    return size(names(long)[0]) if names(long) else ONE
        return ONE

    def master(self, times, whole, local):
        """T(n) = times * T(n / 2) + local"""
        import math

        name = names(whole)[0] if names(whole) else None
        parts = dict(local[0]).get(name, (0, 0, 0)) if name else (0, 0, 0)
        own, split = parts[1], math.log2(times)
        if own > split:
            return local
        if own == split:
            return mul(local, log(whole))
        return power(whole, int(split) if split == int(split) else round(split, 2))


# --- Writing it down --------------------------------------------------------------------


class Writer:
    """Turns costs into text, giving sizes the letters people expect."""

    LETTERS = "nmkpq"

    def __init__(self, graphs, kinds):
        self.graphs = graphs
        self.kinds = kinds
        self.letters = {}

    def letter(self, name):
        if name in self.letters:
            return self.letters[name]
        base = name.rstrip("^[]")
        if name.endswith("^"):
            letter = "h" if "h" not in self.letters.values() else "k"
        elif base in self.graphs:
            letter = "V"
        else:
            letter = next((x for x in self.LETTERS if x not in self.letters.values()), "x")
        self.letters[name] = letter
        return letter

    def term(self, term):
        parts = {}
        for name, v in term:
            parts[name] = v
        text, logs, tails = [], [], []
        for name in list(parts):
            base = name[:-2] if name.endswith("[]") else None
            if base in self.graphs:
                b, p, l = parts.pop(name)
                nodes = parts.get(base, (0, 0, 0))
                pairs = min(p, nodes[1])
                rest = nodes[1] - pairs + (p - pairs)
                parts[base] = (nodes[0], rest, nodes[2] or l)
                if pairs:
                    self.letters.setdefault(base, "V")
                    self.letters.setdefault(name, "E")
                    alone = pairs == 1 and rest == 0
                    text.append("(V + E)" if alone else "E" if pairs == 1 else f"E^{_n(pairs)}")
        for name, (b, p, l) in parts.items():
            letter = self.letter(name)
            if p:
                text.append(letter if p == 1 else f"√{letter}" if p == 0.5 else f"{letter}√{letter}" if p == 1.5 else f"{letter}^{_n(p)}")
            if b:
                tails.append(f"{letter}!" if b == FACTORIAL else f"{_n(b)}^{letter}")
            if l:
                logs.append(f"log {letter}" if l == 1 else f"log^{_n(l)} {letter}")
        order = {letter: i for i, letter in enumerate("nmkpqVEh")}
        text.sort(key=lambda t: order.get(t[0], 9))
        tails.sort(key=lambda t: order.get(t.strip("!0123456789^.")[:1], 9))
        body = " * ".join([*text, *tails])
        ending = " * ".join(logs)
        if body and ending:
            return f"{body} {ending}"
        return body or ending or "1"

    def cost(self, cost):
        ways = [(self.term(t), t) for t in cost]
        order = {letter: i for i, letter in enumerate("nmkpqVEh")}
        ways.sort(key=lambda w: (-round(score((w[1],)), 6), order.get(w[0].lstrip("(")[:1], 9)))
        if any(any(n in self.graphs and p >= 2 for n, (_, p, _) in t) for _, t in ways):
            ways = [w for w in ways if w[0] != "(V + E)"]  # there are at most V^2 links
        text = " + ".join(dict.fromkeys(w for w, _ in ways))
        logs = [dict(t) for t in cost]
        if len(cost) == 2 and not any(n.rstrip("[]^") in self.graphs for n in names(cost)):  # n * m log n + n * m log m is n * m log (n * m)
            bare = [{n: (b, p, 0) for n, (b, p, l) in t.items() if b or p} for t in logs]
            own = [[n for n, v in t.items() if v[2] == 1] for t in logs]
            if bare[0] == bare[1] and all(len(o) == 1 for o in own) and own[0] != own[1]:
                body = self.term(tuple(sorted(bare[0].items())))
                inside = " * ".join(self.letter(o[0]) for o in own)
                text = f"log ({inside})" if body == "1" else f"{body} log ({inside})"
        if text.startswith("(") and text.endswith(")") and text.count("(") == 1:
            text = text[1:-1]
        return f"O({text})"

    def bare(self, cost):
        return self.cost(cost)[2:-1]

    def reasons(self, reasons):
        out = []
        for line, text, costs in reasons:
            if not text:
                continue
            links = [c for c in costs if isinstance(c, tuple) and len(names(c)) == 1 and names(c)[0].endswith("[]") and names(c)[0][:-2] in self.graphs]
            if "loop runs" in text and all(c == ONE for c in costs):
                continue
            if links and "loop runs" in text:
                out.append({"line": line, "text": "this loop goes through a node's links: E in all"})
                continue
            text = text.replace("{name}", str(costs[0]) if costs else "it") if "{name}" in text else text
            shown = [self.bare(c) if isinstance(c, tuple) else c for c in costs]
            text = text.format(*shown) if "{}" in text else text
            if out and text.startswith("this loop runs") and out[-1]["text"].startswith("this loop") and out[-1]["line"] < line:
                text += ", inside that one"
            out.append({"line": line, "text": text})
        seen, kept = set(), []
        for r in out:
            key = (r["line"], r["text"])
            if key not in seen:
                seen.add(key)
                kept.append(r)
        return kept[:5]

    def legend(self, shown):
        lines = []
        for name, letter in self.letters.items():
            if not re.search(rf"(?<![a-zA-Z]){letter}(?![a-zA-Z(])", shown):
                continue
            base = name.rstrip("^[]")
            if name == "self":
                lines.append(f"{letter} is the number of items it holds")
            elif letter == "V":
                lines.append(f"V and E are the nodes and links in {base}" if "E" in self.letters.values() else f"V is the number of nodes in {base}")
            elif letter == "E":
                continue
            elif name.endswith("^"):
                lines.append(f"{letter} is the tree's height: about log n if it's balanced, n at worst")
            elif name.endswith("[][]"):
                lines.append(f"{letter} is the size of what's inside those")
            elif name.endswith("[]"):
                lines.append(f"{letter} is the length of each item in {base}")
            elif name.startswith("max("):
                lines.append(f"{letter} is the biggest number in {name[4:-1]}")
            elif name.startswith("the range"):
                lines.append(f"{letter} is how far {name} goes")
            elif self.kinds.get(name) == "int":
                lines.append(f"{letter} is the number {name}" if letter != name else f"{letter} is the number passed in")
            elif self.kinds.get(name) == "node":
                lines.append(f"{letter} is the number of nodes in {name}")
            elif letter == name or name == "the data":
                lines.append(f"{letter} is the size of the data")
            else:
                lines.append(f"{letter} is the length of {name}")
        return lines


def _n(x):
    return str(int(x)) if x == int(x) else str(x)


def guess(source):
    """The guess for the whole program and for each of its functions."""
    tree = ast.parse(source)
    program = Program(tree)
    main = program.main
    main.block(tree.body)
    time, worst, space, why_time, why_space = main.finish()

    graphs, kinds = set(), {}

    def note(values):
        for name, value in values.items():
            if value.kind == "graph":
                graphs.add(name)
            kinds.setdefault(name, value.kind)

    note(main.values)
    results = []
    everything = [(f, None) for f in program.functions.values()]
    everything += [(n, c) for c, cls in program.classes.items() for n in cls.body if isinstance(n, ast.FunctionDef) and (n.name == "__init__" or not n.name.startswith("__"))]
    for function, owner in everything:
        summary = program.summarise(function, owner, main)
        params = [a.arg for a in function.args.args]
        for p in params:
            kind = program.param_kind(function, p)
            if kind == "graph":
                graphs.add(p)
            kinds.setdefault(p, kind)
        results.append((function, owner, summary))
    graphs |= program.graph_names

    def lump(*costs):
        """The main program often builds, uses and prints its data. Give all of it one
        letter, and not three, unless its sizes really multiply together."""
        found = [n for cost in costs for n in names(cost)]
        if found and all(n.startswith("self.") and n.rstrip("^[]") not in graphs for n in found):
            sizes = {n: size("self") for n in found}
            return tuple(replace(cost, sizes) for cost in costs), sizes
        bases = list(dict.fromkeys(n.rstrip("^[]") for n in found))
        plain = [b for b in bases if b not in graphs and not b.startswith("max(")]
        together = any(len({n.rstrip("[]") for n, (_, times, _) in term if times} & set(plain)) > 1 for cost in costs for term in cost)
        if len(plain) < 2 or together or all(len(cost) == 1 for cost in costs):
            return costs, {}
        sizes = {b + end: size("the data" + end) for b in plain for end in ("", "^", "[]", "[][]")}
        return tuple(replace(cost, sizes) for cost in costs), sizes

    def write(time, worst, space, tight, why_time, why_space, rough, together=True):
        if together:
            (time, worst, space, tight), sizes = lump(time, worst, space, tight)
            same = lambda reasons: [(l, t, tuple(replace(c, sizes) if isinstance(c, tuple) else c for c in cs)) for l, t, cs in reasons]
            why_time, why_space = same(why_time), same(why_space)
        writer = Writer(graphs, kinds)
        rank = {name: i for i, name in enumerate(kinds)}
        for name in sorted(dict.fromkeys([*names(time), *names(worst), *names(space)]), key=lambda n: (n.startswith("max("), len(n) - len(n.rstrip("^[]")), rank.get(n, 99))):
            if name.rstrip("[]") not in graphs:
                writer.letter(name)
        text = writer.cost(time)
        if worst != time:
            text = f"{text} on average, {writer.cost(worst)} at worst"
        room = writer.cost(space)
        if tight != space:
            room = f"{room} on average, {writer.cost(tight)} at worst"
        reasons = writer.reasons(why_time), writer.reasons(why_space)
        shown = " ".join([text, room, *(r["text"] for part in reasons for r in part)])
        return {"time": text, "space": room, "why_time": reasons[0], "why_space": reasons[1], "sizes": writer.legend(shown), "rough": rough}

    results = [r for r in results if r[0].name != "__init__" or r[2].worst != ONE or r[2].space != ONE]
    functions = [
        {"name": f"{owner}()" if f.name == "__init__" else f"{owner}.{f.name}" if owner else f.name, "line": f.lineno, **write(s.time, s.worst, s.space, s.tight, s.why_time, s.why_space, s.rough, together=bool(owner))}
        for f, owner, s in results
    ]
    whole = write(time, worst, space, main.tight, why_time, why_space, main.rough)
    called = any(isinstance(n, ast.Call) for s in tree.body if not isinstance(s, (ast.FunctionDef, ast.ClassDef, ast.Import, ast.ImportFrom)) for n in ast.walk(s))
    if results and not called:  # only definitions: speak for the costliest one
        of = {f.lineno: x for (f, _, _), x in zip(results, functions)}
        used_most = [r for r in results if r[0].name != "__init__"] or results
        slow = of[max(used_most, key=lambda r: (score(r[2].worst), score(r[2].space)))[0].lineno]
        big = of[max(results, key=lambda r: score(r[2].space))[0].lineno]
        whole = slow
        if slow is not big and slow["space"] == "O(1)":
            whole = {**slow, "space": big["space"], "why_space": big["why_space"], "sizes": list(dict.fromkeys(slow["sizes"] + big["sizes"]))}
    return {**whole, "functions": functions}


def guess_json(source):
    try:
        return json.dumps(guess(source))
    except Exception:  # a program that's too strange to guess at can still be watched
        return "null"
