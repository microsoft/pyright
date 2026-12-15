# This sample tests static conditions in the header of a generic class
# that refer to a module imported in the enclosing class.

from typing import TypedDict


class Outer:
    import sys

    class TD1[T](TypedDict, total=sys.version_info < (3, 0)):
        a: T

    class TD2[T](TypedDict, total=sys.version_info >= (3, 0)):
        a: T


def func1() -> None:
    td: Outer.TD1[int] = {}


def func2() -> None:
    # This should generate an error.
    td: Outer.TD2[int] = {}
