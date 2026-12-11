# This sample tests instance variables initialized in __new__.

from typing import Self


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
