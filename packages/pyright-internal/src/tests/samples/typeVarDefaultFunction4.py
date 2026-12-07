# This sample tests that assigning Never to a nested generic type does not
# constrain free TypeVars to Unknown, allowing TypeVar defaults to be used.

from collections.abc import Callable, Sequence
from typing import Any, Never


def func1[T = int](x: Sequence[list[T]] = ()) -> list[T]:
    return []


reveal_type(func1(), expected_text="list[int]")
reveal_type(func1([]), expected_text="list[int]")
reveal_type(func1(()), expected_text="list[int]")
reveal_type(func1([[1]]), expected_text="list[int]")


def check_controls(bottom: Sequence[Never], any_seq: Sequence[Any]) -> None:
    reveal_type(func1(bottom), expected_text="list[int]")
    reveal_type(func1(any_seq), expected_text="list[Any]")

    # This should generate an error.
    func1([1])


class Cmd[Request]: ...


class Pump[Request = Never]:
    def __init__(self, commands: Sequence[Cmd[Request]]) -> None: ...


def silent_machine() -> Sequence[Never]:
    return ()


reveal_type(Pump(silent_machine()), expected_text="Pump[Never]")


def direct[T = int](x: Sequence[T]) -> T:
    raise NotImplementedError


reveal_type(direct(silent_machine()), expected_text="Never")


def no_default[T](x: Sequence[list[T]] = ()) -> list[T]:
    return []


reveal_type(no_default(), expected_text="list[Unknown]")
reveal_type(no_default(()), expected_text="list[Unknown]")


def union_ret[T](x: Sequence[list[T]]) -> T | None:
    return None


reveal_type(union_ret(()), expected_text="None")
reveal_type(union_ret([]), expected_text="None")


def with_paramspec[**P = [int]](x: Sequence[Callable[P, None]] = ()) -> Callable[P, None]:
    raise NotImplementedError


reveal_type(with_paramspec(), expected_text="(int) -> None")
reveal_type(with_paramspec(()), expected_text="(int) -> None")


def with_tvt[*Ts = *tuple[int, str]](x: Sequence[tuple[*Ts]] = ()) -> tuple[*Ts]:
    raise NotImplementedError


reveal_type(with_tvt(), expected_text="tuple[int, str]")
reveal_type(with_tvt(()), expected_text="tuple[int, str]")


def merge[T](a: Sequence[list[T]], b: list[T]) -> list[T]:
    return b


reveal_type(merge((), [1]), expected_text="list[int]")


def contra[T = int](x: Sequence[Callable[[T], None]] = ()) -> list[T]:
    return []


reveal_type(contra(), expected_text="list[int]")
reveal_type(contra(()), expected_text="list[int]")


def inv_outer[T = int](x: list[list[T]]) -> list[T]:
    return []


def check_inv_outer(x: list[Never]) -> None:
    # This should generate an error because list is invariant.
    inv_outer(x)

