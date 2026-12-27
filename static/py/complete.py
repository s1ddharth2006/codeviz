"""Suggests how to finish what's being typed, using Jedi.

js/completer.js loads this in a worker of its own, apart from the one that runs
programs. Jedi reads the code without running it.
"""

import json

import jedi

MOST = 400

KINDS = {"param": "variable", "statement": "variable", "instance": "variable"}

environment = jedi.InterpreterEnvironment()
found = []


def complete(source, line, column):
    """Suggestions at a place in the code, as JSON pairs of name and kind."""
    global found
    try:
        found = jedi.Script(source, environment=environment).complete(line, column)[:MOST]
    except Exception:  # Jedi can trip over code that's only half written
        found = []
    typed = source.split("\n")[line - 1][:column]
    after_dot = typed.rstrip("_0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ").endswith(".")
    return json.dumps([[c.name_with_symbols, _kind(c, after_dot)] for c in found])


def _kind(completion, after_dot):
    kind = completion.type
    if completion.name_with_symbols.endswith("="):
        return "argument"
    if after_dot and kind == "function":
        try:
            parent = completion.parent()
        except Exception:
            parent = None
        if parent and parent.type in ("class", "instance"):
            return "method"
    return KINDS.get(kind, kind)


def describe(index, name):
    """How to call one of the last suggestions, and the first line of its help."""
    if index >= len(found) or found[index].name_with_symbols != name:
        return json.dumps(None)
    completion = found[index]
    if name.endswith("="):  # a named argument: show its type and default
        return json.dumps({"calls": [completion.description.removeprefix("param ")], "text": ""})
    try:
        calls = [signature.to_string() for signature in completion.get_signatures()]
        if not calls and completion.type in ("statement", "instance", "param"):
            kinds = sorted({n.name for n in completion.infer()})
            calls = [f"{completion.name}: {' or '.join(kinds)}"] if kinds else []
        text = completion.docstring(raw=True).strip().split("\n\n")[0]
    except Exception:
        calls, text = [], ""
    return json.dumps({"calls": calls[:3], "text": " ".join(text.split())[:300]})
