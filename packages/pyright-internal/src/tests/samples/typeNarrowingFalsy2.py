# This sample tests the printed form of types narrowed by truthiness
# checks and the narrowing of such types to types whose truthiness
# is fixed.

from typing import Literal, assert_type, final


class A: ...


@final
class FalsyA(A):
    def __bool__(self) -> Literal[False]:
        return False


@final
class TruthyA(A):
    def __bool__(self) -> Literal[True]:
        return True


class SubA(A): ...


def func1(x: A | None):
    if x:
        reveal_type(x, expected_text="A & ~AlwaysFalsy")
    else:
        reveal_type(x, expected_text="(A & ~AlwaysTruthy) | None")


def func2(x: A):
    if x:
        reveal_type(x if isinstance(x, FalsyA) else None, expected_text="None")
        reveal_type(x if isinstance(x, TruthyA) else None, expected_text="TruthyA | None")
        reveal_type(x if isinstance(x, SubA) else None, expected_text="(SubA & ~AlwaysFalsy) | None")


def func3(x: A):
    if not x:
        reveal_type(x if isinstance(x, TruthyA) else None, expected_text="None")
        reveal_type(x if isinstance(x, FalsyA) else None, expected_text="FalsyA | None")


def func4(x: A):
    if x:
        match x:
            case FalsyA() | TruthyA():
                reveal_type(x, expected_text="TruthyA")
            case SubA():
                reveal_type(x, expected_text="SubA & ~AlwaysFalsy")


def func5(x: A):
    if x:
        y: A = x
        reveal_type(y, expected_text="A & ~AlwaysFalsy")


def func6(x: A):
    if x:
        # This should generate an error.
        assert_type(x, A)

        # This should generate an error.
        reveal_type(x, expected_text="A")
