# This sample tests that `self.x = ...` assignments don't widen the type
# of an unannotated class-level data descriptor accessed through the class.

from typing import Any, Final, Self, overload


class Descriptor[T]:
    @overload
    def __get__(self, instance: None, owner: type) -> Self: ...

    @overload
    def __get__(self, instance: object, owner: type) -> T: ...

    def __get__(self, instance: object | None, owner: type) -> Self | T: ...

    def __set__(self, instance: object, value: T) -> None: ...

    def __getitem__(self, instance: object) -> object: ...


class Foo:
    field = Descriptor[int]()

    def __init__(self, value: int) -> None:
        self.field = value

    def method(self) -> None:
        reveal_type(type(self).field, expected_text="Descriptor[int]")


foo = Foo(0)
_ = Foo.field[foo]
reveal_type(Foo.field, expected_text="Descriptor[int]")
reveal_type(foo.field, expected_text="int")

# This should generate an error because __set__ expects int.
foo.field = ""


class ManualProperty:
    def _get(self) -> int: ...

    def _set(self, value: int) -> None: ...

    value = property(_get, _set)

    def __init__(self, value: int) -> None:
        self.value = value


reveal_type(ManualProperty.value, expected_text="property")


class FinalComment:
    field = Descriptor[int]()

    def __init__(self, value: int) -> None:
        self.field = value  # type: Final


reveal_type(FinalComment.field, expected_text="Descriptor[int]")


# `__delete__` alone makes a data descriptor, even without `__get__`.
class DeleteOnly:
    def __delete__(self, instance: object) -> None: ...


class DeleteOnlyOwner:
    field = DeleteOnly()

    def __init__(self, value: int) -> None:
        self.field = value


reveal_type(DeleteOnlyOwner.field, expected_text="DeleteOnly")


# A non-data descriptor doesn't intercept `self.field = ...`.
class NonData:
    def __get__(self, instance: object | None, owner: type) -> Self: ...


class NonDataOwner:
    field = NonData()

    def __init__(self, value: str) -> None:
        self.field = value


reveal_type(NonDataOwner.field, expected_text="NonData | str")
NonDataOwner.field = ""


# `cls.field = ...` replaces the descriptor itself.
class ClsOverwrite:
    field = Descriptor[int]()

    def __init__(self, value: int) -> None:
        self.field = value

    @classmethod
    def reset(cls) -> None:
        cls.field = ""


reveal_type(ClsOverwrite.field, expected_text="Descriptor[int] | int | str")


# A metaclass member accessed through its instance is unaffected.
class Meta(type):
    field = Descriptor[int]()

    def __init__(cls, *args: Any) -> None:
        cls.field = 0


class MetaTarget(metaclass=Meta): ...


class SubMeta(Meta, metaclass=Meta): ...


reveal_type(Meta.field, expected_text="Descriptor[int]")
reveal_type(MetaTarget.field, expected_text="Descriptor[int] | int")
reveal_type(SubMeta.field, expected_text="Descriptor[int] | int")


class GenericOwner[T]:
    field = Descriptor[T]()

    def __init__(self, value: T) -> None:
        self.field = value


reveal_type(GenericOwner[int].field, expected_text="Descriptor[int]")


class GenericPlain[T]:
    field = None

    def __init__(self, value: T) -> None:
        self.field = value


class GenericSlots[T]:
    __slots__ = ("field",)

    def __init__(self) -> None:
        self.field = Descriptor[T]()


# These should generate an error because the access is ambiguous.
_ = GenericPlain[int].field
_ = GenericSlots[int].field
