# This sample tests calls to raw staticmethod objects and conditional aliases
# of classmethod descriptors wrapping callable instances.

from typing import Callable, Generic, TypeVar, overload
from typing_extensions import assert_type

class OverloadedWrapper:
    def __init__(self, func: Callable[..., object]) -> None:
        self.func = func

    @overload
    def __call__(self, value: int, /) -> int: ...
    @overload
    def __call__(self, value: str, /) -> str: ...
    def __call__(self, value: int | str, /) -> int | str:
        return value


class StaticMethods:
    @staticmethod
    @OverloadedWrapper
    def identity(value: int | str) -> int | str:
        return value

    @staticmethod
    def plain(value: str) -> str:
        return value

    text = identity("hello")
    number = identity(1)
    called_explicitly = identity.__call__("hello")
    unchanged = plain("hello")

    # This should generate an error.
    identity(b"invalid")


assert_type(StaticMethods.text, str)
assert_type(StaticMethods.number, int)
assert_type(StaticMethods.called_explicitly, str)
assert_type(StaticMethods.unchanged, str)
assert_type(StaticMethods().identity("hello"), str)


T = TypeVar("T")


class GenericWrapper(Generic[T]):
    def __init__(self, payload: list[T]) -> None:
        self.payload = payload

    def __call__(self, owner: type, value: int) -> int:
        return value


def wrap_int(func: Callable[..., int]) -> GenericWrapper[int]:
    return GenericWrapper([0])


def wrap_str(func: Callable[..., int]) -> GenericWrapper[str]:
    return GenericWrapper(["text"])


def check_classmethod_union(flag: bool) -> None:
    class Example:
        @classmethod
        @wrap_int
        def first(cls, value: int) -> int:
            return value

        @classmethod
        @wrap_str
        def second(cls, value: int) -> int:
            return value

        selected = first if flag else second
        reversed_selection = second if flag else first

    assert_type(Example.first.payload, list[int])
    assert_type(Example.second.payload, list[str])
    assert_type(Example.selected.payload, list[int] | list[str])
    assert_type(Example().reversed_selection.payload, list[str] | list[int])
    assert_type(Example.selected(1), int)

    # Each input is invalid for one of the two possible branches.
    Example.selected.payload.append(1)
    Example.reversed_selection.payload.append("text")
