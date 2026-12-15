# This sample tests that a method assigned through "cls" in a method is not
# treated as a class-level alias of a method declared in a base class.

from functools import wraps
from typing import Any


class Base:
    def eval(self) -> int:
        return 0


class Derived(Base):
    def __init_subclass__(cls, **kwargs: Any) -> None:
        super().__init_subclass__(**kwargs)
        original_eval = cls.eval

        @wraps(original_eval)
        def wrapped_eval(self, *args, **kwargs):
            return original_eval(self, *args, **kwargs)

        cls.eval = wrapped_eval


reveal_type(Derived.eval, expected_text="(self: Derived) -> int")


def _impl(self: object) -> int:
    return 1


class Mixed(Base):
    eval = _impl

    def __init_subclass__(cls, **kwargs: Any) -> None:
        super().__init_subclass__(**kwargs)
        original_eval = cls.eval

        @wraps(original_eval)
        def wrapped_eval(self, *args, **kwargs):
            return original_eval(self, *args, **kwargs)

        cls.eval = wrapped_eval


reveal_type(Mixed.eval, expected_text="(self: Mixed) -> int")


class FBase:
    def f(self) -> object:
        return 0


def replacement(self: object) -> str:
    return ""


class AssignedInClassMethod(FBase):
    @classmethod
    def setup(cls) -> None:
        cls.f = replacement


# The assignment applies only after "setup" runs, so the declared type is used.
reveal_type(AssignedInClassMethod().f(), expected_text="object")


class AssignedInInitSubclass(FBase):
    def __init_subclass__(cls, **kwargs: Any) -> None:
        super().__init_subclass__(**kwargs)
        cls.f = replacement


# "__init_subclass__" does not run for the class that defines it.
reveal_type(AssignedInInitSubclass().f(), expected_text="object")


class Mid(FBase):
    f = replacement


class Leaf(Mid):
    @classmethod
    def setup(cls) -> None:
        cls.f = replacement


# The class-level alias is used, but not past a class that reassigns the member
# through "cls", because the older alias may be stale.
reveal_type(Mid().f(), expected_text="str")
reveal_type(Leaf().f(), expected_text="object")


def as_bytes(self: object) -> bytes:
    return b""


class Registry(Mid):
    def __init_subclass__(cls, **kwargs: Any) -> None:
        super().__init_subclass__(**kwargs)
        cls.f = as_bytes


class RegistryLeaf(Registry):
    pass


# At runtime, "Registry.__init_subclass__" installs "as_bytes" on "RegistryLeaf",
# so the older "str" alias in "Mid" must not be used.
reveal_type(RegistryLeaf().f(), expected_text="object")
