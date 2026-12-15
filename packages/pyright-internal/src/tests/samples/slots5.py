# This sample tests instance variables initialized in __new__.

from contextlib import AbstractContextManager
from typing import Self


class TupleAssignment:
    __slots__ = ("_spam", "_ham")

    def __new__(
        cls, value: tuple[int, AbstractContextManager[None]]
    ) -> Self:
        self = super().__new__(cls)
        self._spam, self._ham = value
        return self

    def use(self):
        reveal_type(self._spam, expected_text="int")
        with self._ham:
            pass


class DirectAssignment:
    __slots__ = ("value",)

    def __new__(cls, value: str) -> Self:
        instance = object.__new__(cls)
        instance.value = value
        return instance

    def use(self):
        reveal_type(self.value, expected_text="str")


class AnnotatedSlot:
    __slots__ = ("value",)
    value: int

    def __new__(cls, value: int) -> Self:
        self = super().__new__(cls)
        self.value = value
        return self

    def use(self):
        reveal_type(self.value, expected_text="int")


class ConditionalAssignment:
    __slots__ = ("value",)

    def __new__(
        cls, value: AbstractContextManager[None], initialize: bool
    ) -> Self:
        self = super().__new__(cls)
        if initialize:
            self.value = value
        return self

    def use(self):
        with self.value:  # This should generate two errors
            pass


class Other:
    value: int


class ReturnsOther:
    __slots__ = ("value",)

    def __new__(cls) -> Other:
        self = super().__new__(cls)
        self.value = 1
        return Other()

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class EarlyReturn:
    __slots__ = ("value",)

    def __new__(
        cls, value: AbstractContextManager[None], skip: bool
    ) -> Self:
        self = super().__new__(cls)
        if skip:
            return self
        self.value = value
        return self

    def use(self):
        with self.value:  # This should generate two errors
            pass


class Base:
    __slots__ = ()


class Child(Base):
    __slots__ = ("value",)

    def __new__(cls, value: bytes) -> Self:
        self = super().__new__(cls)
        self.value = value
        return self

    def use(self):
        reveal_type(self.value, expected_text="bytes")


class NormalInit:
    __slots__ = ("value",)

    def __init__(self, value: float):
        self.value = value

    def use(self):
        reveal_type(self.value, expected_text="float")


class IntSubclass(int):
    __slots__ = ("tag",)

    def __new__(cls, x: int, tag: str) -> Self:
        self = super().__new__(cls, x)
        self.tag = tag
        return self

    def use(self):
        reveal_type(self.tag, expected_text="str")


class WithContextAndChained:
    __slots__ = ("a", "b")

    def __new__(cls, value: int, cm: AbstractContextManager[None]) -> Self:
        self = super().__new__(cls)
        with cm:
            pass
        self.a = self.b = value
        try:
            return self
        finally:
            pass

    def use(self):
        a: int = self.a
        b: int = self.b
        reveal_type(a, expected_text="int")
        reveal_type(b, expected_text="int")


class Foreign:
    value: int = 0


class ForeignParent:
    def __new__(cls) -> Foreign:
        return Foreign()


class ForeignReturnSlotted(ForeignParent):
    __slots__ = ("value",)

    def __new__(cls) -> Foreign:
        local = super().__new__(cls)
        local.value = 1
        return local

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class ForeignReturnNonSlotted(ForeignParent):
    def __new__(cls) -> Foreign:
        local = super().__new__(cls)
        local.value = 1
        return local

    def use(self):
        return self.value  # This should generate an error


class ReboundByMatch:
    __slots__ = ("value",)

    def __new__(cls, other: Foreign) -> object:
        local = object.__new__(cls)
        match other:
            case local:
                pass
        local.value = 1
        return local

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class ReboundByDefaultWalrus:
    __slots__ = ("value",)

    def __new__(cls) -> object:
        local = object.__new__(cls)

        def inner(x: Foreign = (local := Foreign())) -> Foreign:
            return x

        local.value = 1
        return local

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class ReboundByNonlocal:
    __slots__ = ("value",)

    def __new__(cls) -> object:
        local = object.__new__(cls)

        def inner() -> None:
            nonlocal local
            local = Foreign()

        inner()
        local.value = 1
        return local

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class EarlyOtherReturn:
    __slots__ = ("value",)

    def __new__(cls, skip: bool) -> Self:
        self = object.__new__(cls)
        if skip:
            return object.__new__(cls)
        self.value = 1
        return self

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class SelfRefSlot:
    __slots__ = ("value",)

    def __new__(cls) -> Self:
        self = super().__new__(cls)
        alias = self.value
        alias.value = 1
        return self

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class ClsAliasNotInstance:
    __slots__ = ("value",)

    def __new__(cls) -> type[Self]:
        local = cls
        local.value = 1
        return local

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class LateOtherReturn:
    __slots__ = ("value",)

    def __new__(cls, flag: bool) -> Self:
        self = object.__new__(cls)
        other = object.__new__(cls)
        self.value = 1
        if flag:
            return other
        return self

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class ReboundAfterAssign:
    __slots__ = ("value",)

    def __new__(cls) -> Self:
        self = object.__new__(cls)
        self.value = 1
        self = object.__new__(cls)
        return self

    def use(self):
        reveal_type(self.value, expected_text="Unbound")


class ComprehensionTargetNotTopLevel:
    __slots__ = ("value",)

    def __new__(cls, items: list[int]) -> Self:
        self = object.__new__(cls)
        _ = [0 for self.value in items]
        return self

    def use(self):
        reveal_type(self.value, expected_text="Unbound")

