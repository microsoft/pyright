# This sample tests that a protocol's expected type doesn't override
# a constructor's type parameter defaults with Unknown.

from typing import Any, Protocol, Self


class SupportsCopy[T](Protocol):
    def copy(self) -> T: ...


def copy[T](obj: SupportsCopy[T]) -> T:
    return obj.copy()


class Series[T = Any]:
    def copy(self) -> Self:
        return self


class Box[T = str]:
    def copy(self) -> Self:
        return self


reveal_type(copy(Series()), expected_text="Series[Any]")
reveal_type(copy(Series[int]()), expected_text="Series[int]")

box = copy(Box())
reveal_type(box, expected_text="Box[str]")

# This should generate an error because the default type argument is str.
wrong: Box[int] = box
