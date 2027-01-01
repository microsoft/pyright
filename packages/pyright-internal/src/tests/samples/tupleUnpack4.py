# This sample tests the handling of a TypeVar whose upper bound is
# a tuple when used for an *args parameter or unpacked in a tuple.

from typing import Callable, TypeVar, Unpack


T = TypeVar("T", bound="tuple[int, ...]")


def func1(*args: Unpack[T]) -> tuple[int, ...]:
    a, *v = args

    reveal_type(a, expected_text="int")

    b: int = a

    # This should generate an error.
    c: str = a

    reveal_type(v, expected_text="list[int]")

    return args


S = TypeVar("S", bound=list[int])


# This should generate an error.
def func2(*args: Unpack[S]) -> int:
    return 0


U = TypeVar("U", bound=tuple[int, str])
V = TypeVar("V", bound=tuple[object, ...])
E = TypeVar("E", bound=tuple[()])


def func3(t: tuple[bytes, *U], u: tuple[int, *V, int], w: tuple[int, *E]):
    a, b, c = t
    reveal_type(a, expected_text="bytes")
    reveal_type(b, expected_text="int")
    reveal_type(c, expected_text="str")

    [d, *e, f] = u
    reveal_type(d, expected_text="int")
    reveal_type(e, expected_text="list[object]")
    reveal_type(f, expected_text="int")

    (g,) = w
    reveal_type(g, expected_text="int")


def func4(t: tuple[bytes, *U], u: tuple[int, *V, int]):
    # This should generate an error.
    a, b = t

    # This should generate an error.
    a, b, c, d = t

    # This should generate an error.
    [a] = u


def func5(t: tuple[bytes, *U], u: tuple[int, *V, int], w: tuple[int, *E]):
    reveal_type(t[1], expected_text="int")
    reveal_type(t[-1], expected_text="str")
    reveal_type(u[-1], expected_text="int")
    reveal_type(w[0], expected_text="int")


def func6(t: tuple[bytes, *U]):
    # This should generate an error.
    t[3]

    # This should generate an error.
    t[-4]


def func8(t: tuple[bytes, *U], u: tuple[int, *V, int]):
    match t:
        case (x, y, z):
            reveal_type(t, expected_text="tuple[bytes, *U@func8]")
            reveal_type(y, expected_text="int")
            reveal_type(z, expected_text="str")

    match t:
        case (x, *y):
            reveal_type(y, expected_text="list[int | str]")

    match u:
        case (x, *y, z):
            reveal_type(y, expected_text="list[object]")


def func9(t: tuple[bytes, *U], u: tuple[int, *V, int]):
    r1 = None
    if len(t) == 3:
        r1 = t
    reveal_type(r1, expected_text="tuple[bytes, *U@func9] | None")

    r2 = None
    if len(t) != 3:
        r2 = t
    reveal_type(r2, expected_text="None")

    r3 = None
    if len(u) == 2:
        r3 = u
    reveal_type(r3, expected_text="tuple[int, *V@func9, int] | None")

    r4 = None
    if len(t) < 3:
        r4 = t
    reveal_type(r4, expected_text="None")

    r5 = None
    if len(t) >= 3:
        r5 = t
    reveal_type(r5, expected_text="tuple[bytes, *U@func9] | None")

    r6 = None
    if len(u) >= 3:
        r6 = u
    reveal_type(r6, expected_text="tuple[int, *V@func9, int] | None")


def func11(t: tuple[bytes, *U]):
    for x in t:
        reveal_type(x, expected_text="bytes | int | str")


def func12(t: tuple[*V], f: Callable[[], None]):
    f(*t)


def func13(t: tuple[bytes, *U], f: Callable[[bytes, int], None]):
    # This should generate an error.
    f(*t)


def func38[S: tuple[int, ...]](t: tuple[int, *S]) -> S: ...


def func39(t: tuple[int, ...]):
    # This should generate an error.
    func38(t)
