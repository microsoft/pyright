# This sample tests the access of a ClassVar that uses Self in its
# declaration.

# It's not clear whether this should be permitted. Arguably, it's not
# type safe, but mypy admits it. This should be clarified in the typing
# spec.

from typing import Callable, ClassVar, Self, TypeVar


class Parent:
    x: ClassVar[dict[str, Self]] = {}

    @classmethod
    def __init_subclass__(cls):
        cls.x = {}


class Baz:
    values: ClassVar[list[Self]]
    items: list[Self]
    on_event: Callable[[Self], None]
    cb: Callable[[Self], Self]


Baz.values = []
Baz.values = [Baz()]

# This should generate an error.
Baz.values = [1]


class Child(Baz):
    pass


Child.values = []
Child.values = [Child()]

# This should generate an error.
Child.values = [Baz()]


baz = Baz()
baz.items = []
baz.items = [Baz()]

child = Child()
child.items = []
child.items = [Child()]

# This should generate an error.
child.items = [Baz()]


def test_union_self(u: Baz | Child) -> None:
    u.items = []
    u.on_event = lambda x: None
    u.cb = lambda x: x


_T = TypeVar("_T")


class MethodHost:
    attr: int

    def method_self(self: Self, x: int) -> int:
        return x

    def method_tv(self: _T, x: _T) -> _T:
        return x


MethodHost.method_self = lambda self, x: (
    reveal_type(self, expected_text="MethodHost"),
    reveal_type(x, expected_text="int"),
    # This should generate an error.
    x.nonexistent(),
)[2]

MethodHost.method_tv = lambda self, x: (
    reveal_type(self, expected_text="MethodHost"),
    reveal_type(x, expected_text="MethodHost"),
    self if self.attr > 0 else x,
)[2]
