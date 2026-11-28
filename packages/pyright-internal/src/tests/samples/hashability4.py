# This sample tests hashability of classes whose __hash__ is
# assigned to an instance.

# pyright: reportIncompatibleMethodOverride=false


class InstHashNone:
    def __init__(self):
        self.__hash__ = None  # pyright: ignore[reportAttributeAccessIssue]


class ClassHashNoneDefault:
    __hash__: None = None


class ClassHashNone(InstHashNone, ClassHashNoneDefault):
    pass


def func1(x: InstHashNone):
    _ = {x}


def func2(x: ClassHashNone):
    # This should generate an error.
    _ = {x}
