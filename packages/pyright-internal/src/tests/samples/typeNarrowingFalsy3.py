# This sample tests that a narrowing that replaces the class of a value
# applies the truthiness that a truthiness test established for it.

from typing import Literal, TypeIs, cast, final


class A: ...


@final
class FalsyA(A):
    def __bool__(self) -> Literal[False]: ...


class B(A):
    def __bool__(self) -> bool: ...


def is_falsy_a(val: A) -> TypeIs[FalsyA]: ...


def func1(a: A):
    if a:
        if is_falsy_a(a):
            reveal_type(a)


def func2(a: A):
    if a:
        if isinstance(a, B):
            if not a:
                reveal_type(a)


def func3(n: int):
    if type(n) is int and n:
        if n == 1:
            reveal_type(n, expected_text="Literal[1]")


def func4(a: A):
    if a:
        # This should generate an error.
        isinstance(a, FalsyA)

        # This should generate an error.
        cast(A, a)


def func5(a: A):
    if a:
        match a:
            # This should generate an error.
            case FalsyA():
                pass


def func6(n: int):
    if type(n) is int and n:
        # This should generate an error.
        if n == 0:
            pass

        # This should generate an error.
        if n in (0,):
            pass
