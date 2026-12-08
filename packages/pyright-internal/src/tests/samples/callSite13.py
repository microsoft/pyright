# This sample tests that call-site return type inference binds a *args
# parameter to a tuple of the matched argument types.

from typing import Iterator


class Expr:
    pass


class Set:
    def __iter__(self) -> Iterator[Expr]:
        raise NotImplementedError


class Integers(Set):
    pass


def _sympify(a):
    return a


class ImageSet(Set):
    def __new__(cls, flambda, *sets):
        sets = [_sympify(s) for s in sets]
        if flambda is None and len(sets) == 1:
            return sets[0]
        return super().__new__(cls)


def union(*args: Set) -> Set:
    return args[0]


value = ImageSet(lambda n: n + 1, Integers())
reveal_type(value, expected_text="Integers | ImageSet")
union(value)


class Box:
    def __iter__(self):
        return iter([1])


def collect(tag, *xs):
    return [x for x in xs]


reveal_type(collect(0, Box()), expected_text="list[Box]")
reveal_type(collect(0, [1]), expected_text="list[list[int]]")


def rest(a, *others):
    return others


def as_int(v: int) -> int:
    return v


def as_str(v: str) -> str:
    return v


def as_bytes(v: bytes) -> bytes:
    return v


reveal_type(rest(as_int(1), as_str(""), as_bytes(b"")), expected_text="tuple[str, bytes]")
reveal_type(rest(as_int(1), *[as_str("")]), expected_text="tuple[str, ...]")
reveal_type(rest(as_int(1), *[as_str("")], *[b""]), expected_text="Unknown")


def unpack_unknown(xs, y):
    # If no argument type is known, *others stays Unknown rather than
    # being bound to a tuple of Unknowns.
    reveal_type(rest(as_int(1), *xs), expected_text="Unknown")
    reveal_type(rest(as_int(1), y), expected_text="Unknown")
    reveal_type(rest(as_int(1), y, *xs), expected_text="Unknown")

    # If some argument types are known, *others is still bound to a tuple.
    reveal_type(rest(as_int(1), as_str(""), y), expected_text="tuple[str, Unknown]")
    reveal_type(rest(as_int(1), as_str(""), *xs), expected_text="tuple[str, *tuple[Unknown, ...]]")

for _ in range(2):
    reveal_type(rest(0, 1, "a"), expected_text="tuple[int, str]")


def kwargs_func(a, **kw):
    return kw


# A keyword argument that happens to share the **kwargs parameter's
# name must not be bound directly to that parameter.
reveal_type(kwargs_func(as_int(1), kw=as_str("")), expected_text="Unknown")
