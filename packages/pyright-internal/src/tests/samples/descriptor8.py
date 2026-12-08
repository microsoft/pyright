# This sample tests that instance-level assignments (`self.attr = ...`) do not
# contaminate the inferred class-level type of unannotated class descriptors.

from __future__ import annotations

from dataclasses import dataclass
from functools import cached_property
from typing import Any, Callable, ClassVar, Self, TypedDict, overload


class Descriptor[T]:
    def __init__(self, attr: str, default: T) -> None:
        self.__attr = attr
        self.default = default

    @overload
    def __get__(self, instance: None, owner: type) -> Self: ...

    @overload
    def __get__(self, instance: object, owner: type) -> T: ...

    def __get__(self, instance: object | None, owner: type) -> T | Self:
        if instance is None:
            return self
        return getattr(instance, self.__attr, self.default)

    def __set__(self, instance: object, value: T) -> None:
        setattr(instance, self.__attr, value)

    def __getitem__(self, instance: object) -> object:
        return instance

    def descriptor_method(self) -> str:
        return self.__attr


# Data descriptor set in __init__ and other instance methods.
class Foo:
    field = Descriptor[int]("_field", 0)

    def __init__(self, field_value: int) -> None:
        self.field = field_value


foo = Foo(0)
_ = Foo.field[foo]
reveal_type(Foo.field, expected_text="Descriptor[int]")
reveal_type(foo.field, expected_text="int")

# This should generate an error because __set__ expects int.
foo.field = "wrong"


class FooMethod:
    field = Descriptor[float]("_field", 0.0)

    def set_field(self, value: float) -> None:
        self.field = value
        reveal_type(type(self).field, expected_text="Descriptor[float]")
        _ = type(self).field.descriptor_method()


# Manual property(...) data descriptor.
class ManualProperty:
    def _get_value(self) -> int:
        return 0

    def _set_value(self, value: int) -> None:
        pass

    value = property(_get_value, _set_value)

    def update(self, value: int) -> None:
        self.value = value
        reveal_type(type(self).value, expected_text="property")


reveal_type(ManualProperty.value, expected_text="property")
reveal_type(ManualProperty().value, expected_text="Any | int")


# Asymmetric data descriptor (__get__ returns str, __set__ accepts int).
class AsymDesc:
    @overload
    def __get__(self, instance: None, owner: type) -> Self: ...

    @overload
    def __get__(self, instance: object, owner: type) -> str: ...

    def __get__(self, instance: object | None, owner: type) -> str | Self:
        if instance is None:
            return self
        return ""

    def __set__(self, instance: object, value: int) -> None:
        pass


class AsymOwner:
    field = AsymDesc()

    def __init__(self, x: int) -> None:
        self.field = x

    def update(self, x: int) -> None:
        self.field = x
        reveal_type(type(self).field, expected_text="AsymDesc")


reveal_type(AsymOwner.field, expected_text="AsymDesc")
reveal_type(AsymOwner(1).field, expected_text="str | int")

# This should generate an error because AsymDesc.__set__ expects int.
AsymOwner(1).field = "wrong"


# Default-None data descriptor assigned a wider type on self (e.g. reactive(None)):
# class access stays Field[None], while instance reads preserve baseline union typing.
class Field[T]:
    def __init__(self, default: T) -> None:
        self.default = default

    @overload
    def __get__(self, instance: None, owner: type) -> Self: ...

    @overload
    def __get__(self, instance: object, owner: type) -> T: ...

    def __get__(self, instance: object | None, owner: type) -> T | Self:
        if instance is None:
            return self
        return self.default

    def __set__(self, instance: object, value: T) -> None:
        pass


class Job:
    result = Field(None)

    def finish(self, r: str) -> None:
        self.result = r

    def label(self) -> str:
        if self.result is None:
            return "pending"
        # This should generate an error because str has no attribute "uper".
        return self.result.uper()

    def history(self) -> list[str | None]:
        items = [self.result]
        items.append("x")
        return items


reveal_type(Job.result, expected_text="Field[None]")
reveal_type(Job().result, expected_text="str | None")


# In-class writes to unannotated descriptors must not fail when bidirectional
# inference does not provide an expected type for list/dict literals.
class CfgTD(TypedDict):
    a: int


class ContextualInitOwner:
    vals = Descriptor[list[float]]("_vals", [])
    cfg = Descriptor[CfgTD]("_cfg", {"a": 0})

    def __init__(self) -> None:
        self.vals = [1, 2]
        self.cfg = {"a": 1}


reveal_type(ContextualInitOwner.vals, expected_text="Descriptor[list[float]]")
reveal_type(ContextualInitOwner().vals, expected_text="list[float] | list[int]")
reveal_type(ContextualInitOwner.cfg, expected_text="Descriptor[CfgTD]")
reveal_type(ContextualInitOwner().cfg, expected_text="CfgTD | dict[str, int]")


# Data descriptor without __get__ (validator pattern storing in instance __dict__):
# class access stays the descriptor, while instance reads still see instance values.
class Positive:
    def __set_name__(self, owner: type, name: str) -> None:
        self.name = name

    def __set__(self, instance: object, value: int) -> None:
        instance.__dict__[self.name] = value


class BasePositive:
    qty = Positive()


class InheritedItem(BasePositive):
    def __init__(self, qty: int) -> None:
        self.qty = qty

    def double(self) -> int:
        return self.qty * 2


reveal_type(InheritedItem.qty, expected_text="Positive")
reveal_type(InheritedItem(3).qty, expected_text="int")
_ = InheritedItem(3).qty + 1


class SameClassItem:
    qty = Positive()

    def __init__(self, qty: int) -> None:
        self.qty = qty

    def check(self) -> int:
        if isinstance(self.qty, int):
            reveal_type(self.qty, expected_text="int")
            return self.qty + 1
        return 0


reveal_type(SameClassItem.qty, expected_text="Positive")
reveal_type(SameClassItem(3).qty, expected_text="Positive | int")


# Delete-only data descriptor with __get__.
class DelOnlyDesc:
    @overload
    def __get__(self, instance: None, owner: type) -> Self: ...

    @overload
    def __get__(self, instance: object, owner: type) -> int: ...

    def __get__(self, instance: object | None, owner: type) -> int | Self:
        if instance is None:
            return self
        return 1

    def __delete__(self, instance: object) -> None:
        pass


class DelOnlyOwner:
    field = DelOnlyDesc()

    def __init__(self) -> None:
        self.field = 42


reveal_type(DelOnlyOwner.field, expected_text="DelOnlyDesc")
reveal_type(DelOnlyOwner().field, expected_text="int")

# This should generate an error because DelOnlyDesc has no __set__.
DelOnlyOwner.field = 42


# Non-data descriptor (__get__ only): class access stays descriptor,
# while instance access includes instance-dict shadowing.
class NonDataDesc[T]:
    @overload
    def __get__(self, instance: None, owner: type) -> Self: ...

    @overload
    def __get__(self, instance: object, owner: type) -> T: ...

    def __get__(self, instance: object | None, owner: type) -> T | Self:
        if instance is None:
            return self
        raise NotImplementedError


class NonDataOwner:
    field = NonDataDesc[int]()

    def __init__(self, s: str) -> None:
        self.field = s


reveal_type(NonDataOwner.field, expected_text="NonDataDesc[int]")
reveal_type(NonDataOwner("hi").field, expected_text="int | str")

# This should generate an error because class-level field has type NonDataDesc[int].
NonDataOwner.field = "bad"


# Order-independence check: instance access before class access.
class NonDataInstanceFirst:
    field = NonDataDesc[int]()

    def __init__(self, s: str) -> None:
        self.field = s


reveal_type(NonDataInstanceFirst("hi").field, expected_text="int | str")
reveal_type(NonDataInstanceFirst.field, expected_text="NonDataDesc[int]")


class ManualCachedProp:
    def _compute(self) -> int:
        return 1

    val = cached_property(_compute)

    def prime(self, v: int) -> None:
        self.val = v
        reveal_type(type(self).val, expected_text="cached_property[int]")


reveal_type(ManualCachedProp.val, expected_text="cached_property[int]")
reveal_type(ManualCachedProp().val, expected_text="int")


# Dataclass with unannotated data descriptor.
@dataclass
class DataClassWithDesc:
    x: int
    field = Descriptor[int]("_field", 0)

    def update(self, v: int) -> None:
        self.field = v
        reveal_type(type(self).field, expected_text="Descriptor[int]")


reveal_type(DataClassWithDesc.field, expected_text="Descriptor[int]")
reveal_type(DataClassWithDesc(1).field, expected_text="int")


# Generic owners (including descriptors parameterized by owner TypeVar) and mixin MRO.
class GenericDesc[T]:
    @overload
    def __get__(self, instance: None, owner: type) -> Self: ...

    @overload
    def __get__(self, instance: object, owner: type) -> T: ...

    def __get__(self, instance: object | None, owner: type) -> T | Self:
        if instance is None:
            return self
        raise NotImplementedError

    def __set__(self, instance: object, value: T) -> None:
        pass


class GenericOwner[U]:
    field = Descriptor[int]("_field", 0)
    typed_field = GenericDesc[U]()

    def __init__(self, x: U, v: int) -> None:
        self.x = x
        self.field = v
        self.typed_field = x


reveal_type(GenericOwner[str].field, expected_text="Descriptor[int]")
reveal_type(GenericOwner[str]("a", 1).field, expected_text="int")
reveal_type(GenericOwner[str].typed_field, expected_text="GenericDesc[str]")
reveal_type(GenericOwner[str]("a", 1).typed_field, expected_text="str")


class GenericPlainOwner[U]:
    plain = None

    def __init__(self, x: U) -> None:
        self.plain = x


# This should generate an error because plain is a generic instance variable.
_ = GenericPlainOwner[str].plain


class GenericDeclaredDescOwner[U]:
    a: GenericDesc[U] = GenericDesc[U]()


class GenericSlottedDescOwner[U]:
    __slots__ = ("a",)

    def __init__(self) -> None:
        self.a = GenericDesc[U]()


# This should generate an error because a has an explicit non-ClassVar annotation.
_ = GenericDeclaredDescOwner[int].a

# This should generate an error because a is a __slots__ member.
_ = GenericSlottedDescOwner[int].a


class MixinA:
    field = Descriptor[int]("_field", 0)


class MixinB:
    field = Descriptor[str]("_field", "")


class CombinedMixin(MixinA, MixinB):
    def __init__(self, v: int) -> None:
        self.field = v


reveal_type(CombinedMixin.field, expected_text="Descriptor[int]")
reveal_type(CombinedMixin(1).field, expected_text="int")


# Magic method implemented via descriptor is resolved consistently on base and subclass.
class CallDesc:
    def __get__(self, instance: object | None, owner: type) -> Callable[[int], int]:
        return lambda x: x


class CallBase:
    __call__ = CallDesc()

    def __init__(self) -> None:
        self.__call__ = 5


class CallSub(CallBase):
    pass


reveal_type(CallBase()(1), expected_text="int")
reveal_type(CallSub()(1), expected_text="int")


# Metaclass descriptors: data descriptor vs non-data descriptor.
class MetaWithDataDesc(type):
    field = Descriptor[int]("_field", 0)

    def __init__(cls, name: str, bases: tuple[type, ...], ns: dict[str, Any]) -> None:
        super().__init__(name, bases, ns)
        cls.field = 1


class DataMetaTarget(metaclass=MetaWithDataDesc):
    pass


reveal_type(MetaWithDataDesc.field, expected_text="Descriptor[int]")
reveal_type(DataMetaTarget.field, expected_text="Descriptor[int] | int")


class MetaWithNonDataDesc(type):
    field = NonDataDesc[int]()

    def __init__(cls, name: str, bases: tuple[type, ...], ns: dict[str, Any]) -> None:
        super().__init__(name, bases, ns)
        cls.field = "hello"


class NonDataMetaTarget(metaclass=MetaWithNonDataDesc):
    pass


reveal_type(MetaWithNonDataDesc.field, expected_text="NonDataDesc[int]")
reveal_type(NonDataMetaTarget.field, expected_text="NonDataDesc[int] | str")


# Reordered declarations, tuple unpacking, and augmented assignment.
class ReorderedAndCompound:
    def __init__(self, x: int, y: str) -> None:
        self.a, self.b = x, y
        self.a += 1

    a = Descriptor[int]("_a", 0)
    b = Descriptor[str]("_b", "")


reveal_type(ReorderedAndCompound.a, expected_text="Descriptor[int]")
reveal_type(ReorderedAndCompound.b, expected_text="Descriptor[str]")
reveal_type(ReorderedAndCompound(1, "s").a, expected_text="int")
reveal_type(ReorderedAndCompound(1, "s").b, expected_text="str")


# ClassVar behavior: data descriptor allowed, non-data / Any-derived / fake rejected.
class DynamicBase(Any):
    pass


class FakeDesc:
    def __init__(self) -> None:
        self.__get__ = lambda inst, owner: 1
        self.__set__ = lambda inst, val: None


class ClassVarDescOwner:
    data: ClassVar = Descriptor[int]("_d", 0)
    non_data: ClassVar = NonDataDesc[int]()
    from_any: ClassVar[DynamicBase] = DynamicBase()
    fake: ClassVar[FakeDesc] = FakeDesc()

    def update(self) -> None:
        self.data = 1
        # This should generate an error because __set__ expects int.
        self.data = "wrong"
        # This should generate an error because non_data is a ClassVar without __set__.
        self.non_data = 1
        # This should generate an error because DynamicBase is a ClassVar, not a descriptor.
        self.from_any = DynamicBase()
        # This should generate an error because FakeDesc is a ClassVar, not a descriptor.
        self.fake = FakeDesc()


reveal_type(ClassVarDescOwner.data, expected_text="Descriptor[int]")


# Unaffected controls:
# 1. Normal class variable with default assigned on self keeps combined inferred type.
class NormalWithDefault:
    x = None

    def __init__(self, v: int) -> None:
        self.x = v


reveal_type(NormalWithDefault.x, expected_text="int | None")
reveal_type(NormalWithDefault(1).x, expected_text="int | None")


# 2. Union declaration order is preserved for non-descriptor symbols.
class UnionOrderControl:
    def m1(self) -> None:
        self.x = 1

    @classmethod
    def m2(cls) -> None:
        cls.x = ""


reveal_type(UnionOrderControl.x, expected_text="int | str")
reveal_type(UnionOrderControl().x, expected_text="int | str")


# 3. Class-level overwrite (cls.field / ClassName.field) still widens class attribute type.
class ClsOverwrite:
    field = Descriptor[int]("_field", 0)

    def __init__(self, v: int) -> None:
        self.field = v

    @classmethod
    def replace(cls) -> None:
        cls.field = 42


reveal_type(ClsOverwrite.field, expected_text="Descriptor[int] | int")


class ClassNameOverwrite:
    field = Descriptor[int]("_field", 0)

    def __init__(self, v: int) -> None:
        self.field = v

    def replace(self) -> None:
        ClassNameOverwrite.field = 42


reveal_type(ClassNameOverwrite.field, expected_text="Descriptor[int] | int")


# 4. Class inheriting from Any is not treated as a concrete descriptor.
class DynamicOwner:
    field = DynamicBase()

    def __init__(self, v: int) -> None:
        self.field = v


reveal_type(DynamicOwner.field, expected_text="Any | int")
reveal_type(DynamicOwner(1).field, expected_text="Any | int")


# 5. Instance-only __get__/__set__ is not a descriptor.
class FakeDescOwner:
    field = FakeDesc()

    def __init__(self, v: int) -> None:
        self.field = v


reveal_type(FakeDescOwner.field, expected_text="FakeDesc | int")
reveal_type(FakeDescOwner(1).field, expected_text="FakeDesc | int")


# 6. Descriptor class object (not instance) is not treated as a descriptor.
class ClassObjOwner:
    field = Descriptor

    def __init__(self) -> None:
        self.field = int


reveal_type(ClassObjOwner.field, expected_text="type[Descriptor[T@Descriptor]] | type[int]")


# 7. Conditional class body mixing descriptor and non-descriptor keeps combined type.
def cond() -> bool:
    return True


class MixedClassBody:
    if cond():
        field = AsymDesc()
    else:
        field = 1.5

    def __init__(self, v: int) -> None:
        self.field = v


reveal_type(MixedClassBody.field, expected_text="AsymDesc | float | int")
reveal_type(MixedClassBody(1).field, expected_text="str | float | int")


# 8. Conditional class body with data descriptor and non-data descriptor:
# class access stays union of descriptors, instance access includes instance write.
class UnionDataAndNonData:
    if cond():
        field = AsymDesc()
    else:
        field = NonDataDesc[bytes]()

    def __init__(self, v: float) -> None:
        self.field = v


reveal_type(UnionDataAndNonData.field, expected_text="AsymDesc | NonDataDesc[bytes]")
reveal_type(UnionDataAndNonData(1.0).field, expected_text="str | bytes | float")
