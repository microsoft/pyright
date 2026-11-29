# Callable objects wrapped by classmethod and staticmethod retain their attributes
# and signatures when accessed directly, through an instance, or through super().

from __future__ import annotations

import sys
from typing import Callable, Generic, Protocol, TypeVar, overload
from typing_extensions import ParamSpec, assert_type

T = TypeVar("T")
P = ParamSpec("P")


class Wrapper(Protocol[P, T]):
    items: list[T]

    def __call__(self, *args: P.args, **kwargs: P.kwargs) -> T: ...


def wrap(f: Callable[P, T]) -> Wrapper[P, T]: ...


class Base(Generic[T]):
    @classmethod
    @wrap
    def method(cls, value: T) -> T:
        return value


class Middle(Base[T]):
    pass


class Child(Middle[int]):
    @classmethod
    def run(cls):
        assert_type(super().method.items, list[int])
        assert_type(super().method(1), int)
        # This should generate an error.
        super().method.items.append("bad")

    def run_instance(self):
        assert_type(super().method.items, list[int])


assert_type(Child.method.items, list[int])


class OverloadedWrapper:
    value: str = "ready"

    @overload
    def __call__(self, owner: type[int], value: int) -> int: ...
    @overload
    def __call__(self, owner: type[object], value: str) -> str: ...
    def __call__(self, owner: type[object], value: int | str) -> int | str:
        return value


def wrap_overloads(f: Callable[..., object]) -> OverloadedWrapper:
    return OverloadedWrapper()


class OverloadedBase:
    @classmethod
    @wrap_overloads
    def method(cls, value: object) -> object:
        return value


class OverloadedChild(OverloadedBase):
    @classmethod
    def run(cls):
        assert_type(super().method.value, str)


assert_type(OverloadedBase.method.value, str)
assert_type(OverloadedChild().method("text"), str)
# This should generate an error. Only the second overload can bind OverloadedBase.
OverloadedBase.method(1)


class IntWrapper(Protocol):
    value: int

    def __call__(self, owner: type[object], value: int) -> int: ...


class StrWrapper(Protocol):
    value: str

    def __call__(self, owner: type[object], value: int) -> int: ...


class EquivalentWrapper(Protocol):
    value: int

    def __call__(self, owner: type[object], value: int) -> int: ...


def wrap_int(f: Callable[..., int]) -> IntWrapper: ...


def wrap_str(f: Callable[..., int]) -> StrWrapper: ...


def wrap_equivalent(f: Callable[..., int]) -> EquivalentWrapper: ...


class Original:
    @classmethod
    @wrap_int
    def cm(cls, value: int) -> int:
        return value

    @staticmethod
    @wrap_int
    def sm(owner: type[object], value: int) -> int:
        return value


class Incompatible(Original):
    # This should generate an error because the exposed value is no longer an int.
    @classmethod
    @wrap_str
    def cm(cls, value: int) -> int:
        return value

    # This should generate the same error for a static method.
    @staticmethod
    @wrap_str
    def sm(owner: type[object], value: int) -> int:
        return value


class Compatible(Original):
    @classmethod
    @wrap_equivalent
    def cm(cls, value: int) -> int:
        return value


class Stacked:
    @classmethod
    @staticmethod
    @wrap_int
    def method(owner: type[object], value: int) -> int:
        return value


if sys.version_info < (3, 9):
    # This should generate an error because a wrapped staticmethod is not callable.
    Stacked.method(1)
elif sys.version_info < (3, 13):
    assert_type(Stacked.method(Stacked, 1), int)
else:
    assert_type(Stacked.method(1), int)
