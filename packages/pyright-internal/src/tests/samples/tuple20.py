# This sample tests that an empty tuple (or an unpacked variadic tuple matching
# zero elements) uses Never rather than Any for the variadic slot.

from typing import Any, AnyStr, Callable, Never, overload


def inv_test(x: list[tuple[()]]) -> list[tuple[int, ...]]:
    # This should generate an error because list is invariant.
    return x


def inv_unpacked_test(x: list[tuple[int, str]]) -> list[tuple[int, *tuple[float, ...], str]]:
    # This should generate an error because list is invariant.
    return x


@overload
def ov1(x: tuple[int, ...]) -> int: ...
@overload
# This should generate an error because overload 2 is obscured by overload 1.
def ov1(x: tuple[()]) -> str: ...
def ov1(x: tuple[int, ...]) -> int | str:
    return 1


@overload
# This should generate an error because overload 1 overlaps overload 2 with an
# incompatible return type.
def ov2(x: tuple[()]) -> str: ...
@overload
def ov2(x: tuple[int, ...]) -> int: ...
def ov2(x: tuple[int, ...]) -> int | str:
    return 1


@overload
def ov3(x: tuple[int, ...]) -> int: ...
@overload
def ov3(x: tuple[str, ...]) -> str: ...
def ov3(x: tuple[int, ...] | tuple[str, ...]) -> int | str:
    return 1


def combine[T](a: tuple[T, ...], b: list[T]) -> list[T]:
    return b


def combine_rev[T](b: list[T], a: tuple[T, ...]) -> list[T]:
    return b


reveal_type(combine((), [1]), expected_text="list[int]")
reveal_type(combine_rev([1], ()), expected_text="list[int]")


def plain[T](x: tuple[T, ...]) -> T:
    raise NotImplementedError


reveal_type(plain(()), expected_text="Never")


def constrained(x: tuple[AnyStr, ...]) -> AnyStr:
    raise NotImplementedError


reveal_type(constrained(()), expected_text="Unknown")
b_expected: bytes = constrained(())
reveal_type(b_expected, expected_text="bytes")


def constrained_pair(x: tuple[AnyStr, ...], y: AnyStr) -> AnyStr:
    return y


def constrained_pair_rev(y: AnyStr, x: tuple[AnyStr, ...]) -> AnyStr:
    return y


reveal_type(constrained_pair((), b"hello"), expected_text="bytes")
reveal_type(constrained_pair_rev(b"hello", ()), expected_text="bytes")


class Box[U: (int, str)]:
    def __init__(self, x: U, ys: tuple[U, ...] = ()) -> None: ...


reveal_type(Box("a"), expected_text="Box[str]")
reveal_type(Box("a", ()), expected_text="Box[str]")


def bounded[T: int](x: tuple[T, ...]) -> T:
    raise NotImplementedError


reveal_type(bounded(()), expected_text="Never")


def unpacked[T](x: tuple[int, *tuple[T, ...], str]) -> T:
    raise NotImplementedError


reveal_type(unpacked((1, "a")), expected_text="Never")
reveal_type(unpacked((1, 2, "a")), expected_text="int")


def from_tuple_direct[T = int](x: tuple[T, ...] = ()) -> tuple[T, ...]:
    return x


reveal_type(from_tuple_direct(), expected_text="tuple[()]")
reveal_type(from_tuple_direct(()), expected_text="tuple[()]")


def inv_tuple_anystr(xs: list[tuple[AnyStr, ...]], v: AnyStr) -> None:
    xs.append((v,))


empty_tuples: list[tuple[()]] = [()]
# This should generate an error because list is invariant.
inv_tuple_anystr(empty_tuples, "hello")
# This should generate an error because list is invariant.
inv_tuple_anystr(empty_tuples, b"hello")


def takes_cb[U: (int, str)](cb: Callable[[tuple[U, ...]], None], x: U) -> U:
    return x


def cb_empty(t: tuple[()]) -> None: ...


# This should generate an error because Callable parameter is contravariant.
takes_cb(cb_empty, "hello")


def higher[U: (int, str)](
    f: Callable[[Callable[[tuple[U, ...]], None]], None],
    x: U,
) -> U:
    return x


def g_higher(cb: Callable[[tuple[()]], None]) -> None:
    cb(())


reveal_type(higher(g_higher, "hello"), expected_text="str")
reveal_type(higher(g_higher, 1), expected_text="int")


class Contra[T]:
    def consume(self, x: T) -> None: ...


def make_pair_with_contra[U: (int, str)](
    f: Callable[[U], U],
) -> tuple[Contra[U], U]:
    raise NotImplementedError


def helper_never_int(p: tuple[Contra[Never], int]) -> None: ...


helper_never_int(make_pair_with_contra(lambda s: reveal_type(s, expected_text="int")))


def inv_with_never[T: (int, Never)](xs: list[T]) -> T:
    raise NotImplementedError


def cb_with_never[T: (int, Never)](cb: Callable[[T], None]) -> T:
    raise NotImplementedError


def inv_tuple_with_never[T: (int, Never)](xs: list[tuple[T, ...]]) -> T:
    raise NotImplementedError


def inv_any_first[T: (Any, int)](xs: list[T]) -> T:
    raise NotImplementedError


def inv_any_second[T: (int, Any)](xs: list[T]) -> T:
    raise NotImplementedError


def inv_any_first_locked[T: (Any, int)](v: T, xs: list[T]) -> T:
    return v


def check_never_constraints(
    never_list: list[Never],
    never_cb: Callable[[Never], None],
) -> None:
    reveal_type(inv_with_never(never_list), expected_text="Never")
    reveal_type(cb_with_never(never_cb), expected_text="Never")
    reveal_type(inv_tuple_with_never(empty_tuples), expected_text="Never")
    reveal_type(inv_any_first(never_list), expected_text="Any")
    reveal_type(inv_any_second(never_list), expected_text="Any")
    # This should generate an error because T is already locked to int.
    inv_any_first_locked(1, never_list)

