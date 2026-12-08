# This sample pins the constraint solver's results for higher-order calls
# whose solution would otherwise be a recursive lower bound. The expected
# types match Pyright 1.1.414's finite unions. They guard against leaking
# the callee's type variable (such as T@apply2), recursive types, false
# argument errors, and runaway solving.

from typing import Callable


def apply2[T](f: Callable[[T], T], x: T) -> T: ...


def h[T](f: Callable[[T], T], g: Callable[[T], T], x: T) -> T: ...


def wrap[S](a: S) -> list[S]: ...


def func1[T](x: T, y: list[T] | T) -> None:
    reveal_type(
        apply2(lambda a: [a], x),
        expected_text="list[T@func1] | T@func1 | list[list[T@func1] | T@func1]",
    )
    reveal_type(
        apply2(lambda a: [a, x], x),
        expected_text="list[T@func1] | T@func1 | list[list[T@func1] | T@func1]",
    )


def func2(n: int) -> None:
    reveal_type(apply2(wrap, n), expected_text="int | list[int] | list[int | list[int]]")


def func3(n: int) -> None:
    reveal_type(
        h(wrap, wrap, n),
        expected_text="int | list[int] | list[int | list[int]] | list[int | list[int] | list[int | list[int]]] | list[int | list[int] | list[int | list[int]] | list[int | list[int] | list[int | list[int]]]]",
    )
