# This sample tests instance variables initialized in __new__.

from typing import Final, Self


class A:
    __slots__ = ("initialized", "conditional")

    def __new__(cls, value: int, initialize: bool) -> Self:
        self = super().__new__(cls)
        self.initialized = value
        if initialize:
            self.conditional = value
        return self


class EarlyOtherReturn:
    __slots__ = ("value",)
    value: int

    def __new__(cls, skip: bool) -> Self:
        self = object.__new__(cls)
        if skip:
            return object.__new__(cls)
        self.value = 1
        return self


class BareClsAnnotationInNew:
    x: int

    def __new__(cls) -> Self:
        cls.x: int
        return super().__new__(cls)


class Foreign:
    value: int = 0


class ForeignParent:
    def __new__(cls) -> Foreign:
        return Foreign()


class ForeignReturnUninit(ForeignParent):
    __slots__ = ("value",)
    value: int

    def __new__(cls) -> Foreign:
        local = super().__new__(cls)
        local.value = 1
        return local


class ClsAliasUninit:
    __slots__ = ("value",)
    value: int  # This should generate an error (uninitialized).

    def __new__(cls) -> type[Self]:
        local = cls
        local.value = 1
        return local


class LateOtherReturnUninit:
    __slots__ = ("value",)
    value: int  # This should generate an error (uninitialized).

    def __new__(cls, flag: bool) -> Self:
        self = object.__new__(cls)
        other = object.__new__(cls)
        self.value = 1
        if flag:
            return other
        return self


class ReboundAfterAssignUninit:
    __slots__ = ("value",)
    value: int  # This should generate an error (uninitialized).

    def __new__(cls) -> Self:
        self = object.__new__(cls)
        self.value = 1
        self = object.__new__(cls)
        return self


class ComprehensionTargetUninit:
    __slots__ = ("value",)
    value: int  # This should generate an error (uninitialized).

    def __new__(cls, items: list[int]) -> Self:
        self = object.__new__(cls)
        _ = [0 for self.value in items]
        return self


class FinalForeignReceiver:
    __slots__ = ("value",)
    value: Final[int]  # This should generate errors (Final unassigned + uninitialized).

    def __new__(cls) -> Foreign:
        other = Foreign()
        other.value = 1
        return other


class ChainedInit:
    __slots__ = ("a", "b")
    a: int
    b: int

    def __new__(cls, value: int) -> Self:
        self = super().__new__(cls)
        self.a = self.b = value
        return self

