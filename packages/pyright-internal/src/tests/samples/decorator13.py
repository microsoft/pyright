# This sample tests protocol matching for static methods wrapping callable instances.

from typing import Callable, Protocol, assert_type, overload


class Callback(Protocol):
    @overload
    def __call__(self, value: int, /) -> int: ...
    @overload
    def __call__(self, value: str, /) -> str: ...


def wrap(func: Callable[..., object]) -> Callback: ...


class API(Protocol):
    @overload
    def run(self, value: int, /) -> int: ...
    @overload
    def run(self, value: str, /) -> str: ...


def consume(api: API) -> str:
    return api.run('value').upper()


class Wrapped:
    @staticmethod
    @wrap
    def run(value: int | str) -> int | str:
        return value


assert_type(Wrapped().run(1), int)
assert_type(Wrapped.run('value'), str)
assert_type(consume(Wrapped()), str)


class IntCallback(Protocol):
    def __call__(self, value: int, /) -> int: ...


def wrap_int(func: Callable[..., object]) -> IntCallback: ...


class IntOnly:
    @staticmethod
    @wrap_int
    def run(value: int) -> int:
        return value


# This should generate an error because there is no overload for str.
consume(IntOnly())
