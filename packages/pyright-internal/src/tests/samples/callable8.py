# This sample tests that a Callable value has only the members of
# object besides __call__.

from collections.abc import Callable, Hashable
from types import FunctionType
from typing import Protocol, assert_type


class Callback(Protocol):
    def __call__(self) -> None: ...


class NamedCallback(Protocol):
    __name__: str

    def __call__(self) -> None: ...


def func1(f: Callable[[], None]) -> None:
    assert_type(f.__call__, Callable[[], None])
    assert_type(f.__class__, type[object])


def func2(f: Callable[[], None]) -> None:
    # This should generate an error.
    v = f.__name__


def func3(f: Callable[[], None]) -> None:
    v1: object = f
    v2: Hashable = f
    v3: Callback = f


def func4(f: Callable[[], None]) -> None:
    # This should generate an error.
    v: FunctionType = f


def func5(f: Callable[[], None]) -> None:
    # This should generate an error.
    v: NamedCallback = f


def func6() -> None: ...


def func7() -> None:
    v1 = func6.__name__
    v2: FunctionType = func6
    v3: NamedCallback = func6
