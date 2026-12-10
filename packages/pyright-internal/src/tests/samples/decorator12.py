# Type information from a bound classmethod belongs to the call, while
# attributes forwarded to its wrapper still use the wrapper's own type.

from __future__ import annotations

from typing import Callable, Protocol, Self, TypeVar, assert_type

T = TypeVar("T")


class Factory:
    def __init__(self, f: Callable[..., object]) -> None:
        pass

    def __call__(self, owner: type[T]) -> list[T]:
        return [owner()]


class C:
    @classmethod
    @Factory
    def make(cls) -> list[Self]:
        return [cls()]

    def only_c(self) -> int:
        return 1


class D:
    @classmethod
    @Factory
    def make(cls) -> list[Self]:
        return [cls()]


def use_union(cls: type[C] | type[D], obj: D | C) -> None:
    assert_type(cls.make(), list[C] | list[D])
    assert_type(obj.make(), list[D] | list[C])
    # This should generate an error because D has no only_c.
    cls.make()[0].only_c()


U = TypeVar("U", bound=C)


def use_generic(cls: type[U]) -> list[U]:
    result = cls.make()
    assert_type(result, list[U])
    return result


class Wrapper:
    def __init__(self, f: Callable[..., int]) -> None:
        pass

    def __call__(self, owner: type, value: int) -> int:
        return value

    def retry(self) -> Self:
        return self

    @property
    def identity(self) -> Self:
        return self


class UsesWrapper:
    @classmethod
    @Wrapper
    def method(cls, value: int) -> int:
        return value


assert_type(UsesWrapper.method(1), int)
assert_type(UsesWrapper.method.retry()(UsesWrapper, 1), int)
assert_type(UsesWrapper().method.identity(UsesWrapper, 1), int)
# These should generate errors because the forwarded attributes return the raw wrapper.
UsesWrapper.method.retry()(1)
UsesWrapper().method.identity(1)


class ClassCallback(Protocol):
    def __call__(self, owner: type, value: int) -> int: ...


class StaticCallback(Protocol):
    def __call__(self, value: int) -> int: ...


def wrap_class(f: Callable[..., int]) -> ClassCallback: ...
def wrap_static(f: Callable[..., int]) -> StaticCallback: ...


class Base:
    @classmethod
    @wrap_class
    def cm(cls, value: int) -> int:
        return value

    @staticmethod
    @wrap_static
    def sm(value: int) -> int:
        return value


class Compatible(Base):
    @classmethod
    def cm(cls, value: int) -> int:
        return value

    @staticmethod
    def sm(value: int) -> int:
        return value


class Incompatible(Base):
    # This should generate an error because it rejects calls with an int.
    @classmethod
    def cm(cls, value: str) -> int:
        return len(value)

    # This should generate an error because its result type is incompatible.
    @staticmethod
    def sm(value: int) -> str:
        return str(value)


class DifferentKind(Base):
    # This should generate an error because the method kind changes.
    @staticmethod
    def cm(value: int) -> int:
        return value
