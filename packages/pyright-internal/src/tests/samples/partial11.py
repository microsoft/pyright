# This sample tests regressions in functools.partial handling of unpacked
# TypeVarTuple parameters that were reported during PR review.

from collections.abc import Callable
from functools import partial
from typing import Any, Generic, ParamSpec, TypeVar, TypeVarTuple, assert_type

T = TypeVar("T")
Ts = TypeVarTuple("Ts")


class Handler(Generic[T]):
    def __call__(self, callback: Callable[[*Ts], T], *args: *Ts) -> T:
        return callback(*args)


def callback(a: str, b: int) -> int:
    return b + 1


# The bound argument "a" consumes the first element (str) of the TypeVarTuple
# solution (str, int) derived from the callback parameter, so only int remains.
wrapped = partial(Handler[int](), callback, "a")
reveal_type(wrapped.__call__, expected_text="(*args: *tuple[int]) -> int")

# This should generate no error.
wrapped(1)

# This should generate an error because "a" is not an int.
wrapped("a")

# This should generate an error because only one argument remains.
wrapped("a", 1)


def pack(*args: *Ts) -> tuple[*Ts]:
    return args


# Chained partials accumulate bound arguments: ("a", 1) are bound, then the
# call supplies (5, "ok").
p = partial(partial(pack, "a"), 1)
result = p(5, "ok")
reveal_type(result, expected_text="tuple[str, int, int, str]")

# This should generate an error because result[2] is an int.
result[2].upper()

# Flat control: the same bound arguments in a single partial.
flat = partial(pack, "a", 1)
flat_result = flat(5, "ok")
reveal_type(flat_result, expected_text="tuple[str, int, int, str]")

# This should generate an error because flat_result[2] is an int.
flat_result[2].upper()

# Binding only a prefix of the deferred tuple is valid.
p2 = partial(partial(pack, "a"), "b")
reveal_type(p2(), expected_text="tuple[str, str]")


P = ParamSpec("P")


def flexible(*args: Any, **kwargs: Any) -> str:
    return ""


# The partial of a gradual callable remains gradual, so it is assignable to
# a ParamSpec-based callable.
gradual = partial(flexible, 1)


def preserve(f: Callable[P, str]) -> Callable[P, str]:
    return gradual


def dispatch(cb: Callable[[*Ts], int], *args: *Ts) -> int:
    return cb(*args)


def variadic_callback(*args: *tuple[*tuple[int, ...], str]) -> int:
    return len(args[-1].upper())


# The TypeVarTuple is solved by the callback argument; the bound "done" is
# accepted because the leading portion of the solution is an open-ended tuple.
p3 = partial(dispatch, variadic_callback, "done")
reveal_type(p3.__call__, expected_text="(*args: *tuple[*tuple[int, ...], str]) -> int")


def needs_int(x: int) -> None:
    pass


def check(value: str) -> None:
    bound = partial(pack, value)
    assert_type(bound(value)[0], str)

    # This should generate an error because the result is not an int.
    needs_int(bound(value))
