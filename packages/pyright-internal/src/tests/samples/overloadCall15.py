# This sample tests overload resolution when an inline call to an overloaded
# function with a generic protocol parameter is passed to a generic consumer.

from typing import Protocol, TypeVar, overload

R = TypeVar("R", covariant=True)
T = TypeVar("T")
U = TypeVar("U")


class Copyable(Protocol[R]):
    def copy(self) -> R: ...


@overload
def duplicate(x: Copyable[list[int | T]]) -> list[int | T]: ...


@overload
def duplicate(x: list[T]) -> list[T]: ...


def duplicate(x: Copyable[object]) -> object:
    return x.copy()


def first(x: list[U]) -> U:
    return x[0]


def demo(words: list[str], nums: list[int], mixed: list[int | str]) -> None:
    saved = duplicate(words)
    reveal_type(saved, expected_text="list[str]")
    reveal_type(first(saved), expected_text="str")
    reveal_type(first(duplicate(words)), expected_text="str")
    reveal_type(first(duplicate(nums)), expected_text="int")
    reveal_type(first(duplicate(mixed)), expected_text="int | str")


# Nearby invalid case: neither overload accepts a non-Copyable, non-list argument.
class NotCopyable:
    pass


def invalid_call(nc: NotCopyable) -> None:
    # This should generate an error.
    first(duplicate(nc))


# Variant with a non-list outer generic type and a nested union containing a TypeVar.
class Box(Protocol[R]):
    def get(self) -> R: ...


@overload
def unwrap(x: Box[tuple[int | T, ...]]) -> tuple[int | T, ...]: ...


@overload
def unwrap(x: tuple[T, ...]) -> tuple[T, ...]: ...


def unwrap(x: object) -> object:
    return ()


def head(x: tuple[U, ...]) -> U:
    return x[0]


def demo_tuple(words: tuple[str, ...]) -> None:
    reveal_type(head(unwrap(words)), expected_text="str")
