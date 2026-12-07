# This sample tests that an argument error in a __new__ method is reported
# once even when later arguments solve the class's type parameters.

from typing import Generic, TypeVar, TypeAlias

T = TypeVar("T")

Nested: TypeAlias = "list[Nested[T]]"


class Domain(Generic[T]): ...


class A(Generic[T]):
    def __new__(cls, rep: list[list[T]], dom: Domain[T]): ...


class B(Generic[T]):
    def __new__(cls, rep: Nested[T], dom: Domain[T]) -> "B[T]": ...


class C(Generic[T]):
    def __new__(cls, rep: list[list[T]], dom: Domain[T]) -> "C[T]": ...

    def __init__(self, rep: list[list[T]], dom: Domain[T]) -> None: ...


def func(dom: Domain[int], x: list[int], y: list[list[int]]):
    # This should generate one error.
    A(x, dom)

    # This should generate one error.
    B(x, dom)

    # This should generate two errors (one for __new__ and one for __init__).
    C(x, dom)

    A(y, dom)
    C(y, dom)
