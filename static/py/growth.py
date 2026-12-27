"""Sums over sizes, for complexity.py: `n * m + n log n` and the like.

A cost is a tuple of terms that are added together. A term gives each size it
depends on three numbers: (base, power, log). `n^2 log n` is {n: (0, 2, 1)},
`n * 2^n` is {n: (2, 1, 0)} and `n!` is {n: (FACTORIAL, 0, 0)}. Constant factors
and smaller terms are dropped, as usual for big O.
"""

import math

FACTORIAL = 1000
NOTHING = (0, 0, 0)
ONE = ((),)


def size(name):
    return (((name, (0, 1, 0)),),)


def _term(parts):
    return tuple(sorted((name, v) for name, v in parts.items() if v != NOTHING))


def _covers(a, b):
    """Whether term a grows at least as fast as b. A tree's height, written as its
    size with ^ after it, is never more than its size."""
    a, b = dict(a), dict(b)
    for name in [n for n in b if n.endswith("^") and n not in a]:
        whole, tall = b.get(name[:-1], NOTHING), b.pop(name)
        b[name[:-1]] = (max(whole[0], tall[0]), whole[1] + tall[1], whole[2] + tall[2])
    return all(a.get(name, NOTHING) >= v for name, v in b.items())


def _tidy(terms):
    terms = list(dict.fromkeys(terms))
    kept = [t for t in terms if not any(u != t and _covers(u, t) for u in terms)]
    kept.sort(key=lambda t: -score((t,)))
    return tuple(kept[:4]) or ONE


def add(*costs):
    return _tidy([t for cost in costs for t in cost])


def mul(*costs):
    result = ONE
    for cost in costs:
        terms = []
        for a in result:
            for b in cost:
                parts = dict(a)
                for name, (base, power, log) in b:
                    old = parts.get(name, NOTHING)
                    parts[name] = (max(old[0], base), old[1] + power, old[2] + log)
                terms.append(_term(parts))
        result = _tidy(terms)
    return result


def power(cost, k):
    return _tidy([_term({n: (b, p * k, l * k) for n, (b, p, l) in t}) for t in cost])


def log(cost):
    parts = []
    for term in cost:
        for name, (base, p, _) in term:
            if base:
                parts.append(size(name))
            elif p:
                parts.append((((name, (0, 0, 1)),),))
    return add(*parts) if parts else ONE


def exponential(cost, base):
    """base^cost, for a cost that's a plain size."""
    names = [name for term in cost for name, _ in term]
    return ((tuple(sorted((name, (base, 0, 0)) for name in names)),)) if names else ONE


def names(cost):
    return list(dict.fromkeys(name for term in cost for name, _ in term))


def replace(cost, sizes):
    """Swap sizes for other costs, as when a function is called with something."""
    total = []
    for term in cost:
        product = ONE
        for name, (base, p, l) in term:
            if name not in sizes:
                product = mul(product, ((((name, (base, p, l))),),))
                continue
            new = sizes[name]
            if base:
                product = mul(product, exponential(new, base))
            if p:
                product = mul(product, power(new, p))
            if l:
                product = mul(product, power(log(new), l))
        total.append(product)
    return add(*total)


def score(cost):
    """One number to compare any two costs by, taking every size to be 1,000."""
    n = math.log(1000)

    def one(term):
        total = 0
        for _, (base, p, l) in term:
            if base:
                total += 1000 * (n if base == FACTORIAL else math.log(base))
            total += p * n + l * math.log(n)
        return total

    return max(one(term) for term in cost)
