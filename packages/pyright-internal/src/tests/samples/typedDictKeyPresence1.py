# This sample tests that index assignments and calls that cannot change
# TypedDict key presence do not make their receiver a tracked loop expression.

# A variable-key index assignment in a loop must not collapse recursive
# return inference to Unknown.

class Expr:
    args: tuple = ()
    is_Add = False
    is_Mul = False
    is_number = False
    free_symbols: set = set()

    def func(self, *a) -> "Expr": ...
    def __mul__(self, o) -> "Expr": ...


class Abs(Expr):
    pass


class Add(Expr):
    def __init__(self, *a): ...


class Mul(Expr):
    def __init__(self, *a): ...


def posify(e):
    return e, {}


commonc = Expr()
arg = Expr()
c: list = []
nc: list = []


def separatevars(expr, symbols=[], dict=False, force=False):
    if dict:
        return _separatevars_dict(_separatevars(expr, force), symbols)
    else:
        return _separatevars(expr, force)


def _separatevars(expr, force):
    if isinstance(expr, Abs):
        if arg.is_Mul and (not arg.is_number):
            s = separatevars(arg, dict=True, force=force)
            if s is not None:
                return Mul(*map(expr.func, s.values()))
    _expr = expr
    args = list(expr.args)
    for i, a in enumerate(args):
        args[i] = Mul(*c) * Mul(*nc)  # index assignment inside the loop is required
    nonsepar = Add(*args)
    if len(nonsepar.free_symbols) > 1:
        _expr, reps = posify(_expr) if force else (_expr, {})
        if not _expr.is_Add:
            pass
    return commonc * nonsepar


def _separatevars_dict(expr, symbols):
    if symbols:
        pass
    elif symbols is None:
        return {"coeff": expr}


def use(e: Expr):
    r = _separatevars(e, False)
    reveal_type(r, expected_text="Mul | Expr")


# Worklist calls with no argument or a numeric-literal argument, and deletions
# with a numeric-literal or slice index, cannot change TypedDict key presence
# and must not perturb inference in the loop.
class Resolver:
    def __init__(self, origins: dict[str, dict[str, set[str]]] | None = None) -> None:
        self.origins = origins if origins is not None else {}

    def resolve(self, paths: list[str]) -> list[str]:
        frontier = list(paths)
        expanded: list[str] = []
        while frontier:
            current = frontier.pop()
            if current in expanded:
                continue
            expanded.append(current)
            owner, _, name = current.rpartition(".")
            if owner:
                bindings = self.origins.get(owner, {})
                for origin in bindings.get(name, ()):
                    if origin not in expanded:
                        frontier.append(origin)
        return expanded

    def resolve_pop_first(self, paths: list[str]) -> list[str]:
        frontier = list(paths)
        expanded: list[str] = []
        while frontier:
            current = frontier.pop(0)
            if current in expanded:
                continue
            expanded.append(current)
            owner, _, name = current.rpartition(".")
            if owner:
                bindings = self.origins.get(owner, {})
                for origin in bindings.get(name, ()):
                    reveal_type(origin, expected_text="str")
                    if origin not in expanded:
                        frontier.append(origin)
        return expanded

    def resolve_pop_last(self, paths: list[str]) -> list[str]:
        frontier = list(paths)
        expanded: list[str] = []
        while frontier:
            current = frontier.pop(-1)
            if current in expanded:
                continue
            expanded.append(current)
            owner, _, name = current.rpartition(".")
            if owner:
                bindings = self.origins.get(owner, {})
                for origin in bindings.get(name, ()):
                    reveal_type(origin, expected_text="str")
                    if origin not in expanded:
                        frontier.append(origin)
        return expanded

    def resolve_del_last(self, paths: list[str]) -> list[str]:
        frontier = list(paths)
        expanded: list[str] = []
        while frontier:
            current = frontier[-1]
            if current not in expanded:
                expanded.append(current)
                owner, _, name = current.rpartition(".")
                if owner:
                    bindings = self.origins.get(owner, {})
                    for origin in bindings.get(name, ()):
                        reveal_type(origin, expected_text="str")
                        if origin not in expanded:
                            frontier.append(origin)
            del frontier[-1]
        return expanded