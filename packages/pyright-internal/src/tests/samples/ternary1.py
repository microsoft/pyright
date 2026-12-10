# This sample tests the type of a ternary expression whose condition
# is always truthy or always falsy.

from enum import Enum
from typing import Callable, Literal, assert_type


def func1(f: Callable[[], None], a: int, b: str) -> None:
    assert_type(a if f else b, int | str)


def func2(n: None, a: int, b: str) -> None:
    assert_type(a if n else b, str)


def func3(flag: bool, a: int, b: str) -> None:
    assert_type(a if flag else b, int | str)


class Meta(type):
    def __bool__(cls) -> Literal[False]:
        return False


class FalsyClass(metaclass=Meta):
    pass


class Color(Enum):
    RED = 1


class TruthyWithLen:
    def __bool__(self) -> Literal[True]:
        return True

    def __len__(self) -> int:
        return 0


def func4(a: int, b: str) -> None:
    assert_type(a if FalsyClass else b, str)


def func5(a: int, b: str) -> None:
    assert_type(a if Color else b, int)


def func6(a: int, b: str) -> None:
    assert_type(a if TruthyWithLen else b, int)


def func7(t: TruthyWithLen, a: int, b: str) -> None:
    assert_type(a if t else b, int)


def always_false() -> Literal[False]:
    return False


class InstanceBool:
    def __init__(self) -> None:
        self.__bool__ = always_false

    def __len__(self) -> int:
        return 1


class Empty:
    def __len__(self) -> Literal[0]: ...


class NonEmpty:
    def __len__(self) -> Literal[1]: ...


class MaybeEmpty:
    def __len__(self) -> Literal[0, 1]: ...


def func8() -> None:
    assert_type(1 if InstanceBool() else "", Literal[1, ""])


def func9() -> None:
    assert_type(1 if Empty() else "", Literal[""])


def func10() -> None:
    assert_type(1 if NonEmpty() else "", Literal[1])


def func11() -> None:
    assert_type(1 if MaybeEmpty() else "", Literal[1, ""])


def func12(a: int, b: str) -> None:
    assert_type(a if func3 else b, int)


def wrap[**P](f: Callable[P, None]) -> Callable[P, None]: ...


def func13(a: int, b: str) -> None:
    assert_type(a if wrap(func3) else b, int | str)
