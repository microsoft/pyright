# This sample tests type checking for match statements (as
# described in PEP 634) that contain value patterns.

import typing
import typing_extensions  # pyright: ignore[reportMissingModuleSource]
from dataclasses import dataclass
from enum import Enum, auto
from http import HTTPStatus
from typing import Annotated, Any, Callable, ClassVar, Literal, TypeVar, final

# pyright: reportIncompatibleMethodOverride=false


def handle_reply(reply: tuple[HTTPStatus, str] | tuple[HTTPStatus]):
    match reply:
        case (HTTPStatus.OK as a1, a2):
            reveal_type(a1, expected_text="Literal[HTTPStatus.OK]")
            reveal_type(a2, expected_text="str")

        case (HTTPStatus.NOT_FOUND as d1,):
            reveal_type(d1, expected_text="Literal[HTTPStatus.NOT_FOUND]")


class MyEnum1(Enum):
    V1 = 0
    V2 = 1


class MyClass:
    class_var_1: "MyClass"

    def __eq__(self, object: "MyClass") -> bool: ...


def test_unknown(value_to_match):
    match value_to_match:
        case MyEnum1.V1 as a1:
            reveal_type(a1, expected_text="Unknown")
            reveal_type(value_to_match, expected_text="Unknown")


def test_enum(value_to_match: MyEnum1):
    match value_to_match:
        case MyEnum1.V1 as a1:
            reveal_type(a1, expected_text="Literal[MyEnum1.V1]")
            reveal_type(value_to_match, expected_text="Literal[MyEnum1.V1]")
        case y:
            reveal_type(y, expected_text="Literal[MyEnum1.V2]")
            reveal_type(value_to_match, expected_text="Literal[MyEnum1.V2]")


def test_class_var(value_to_match: str):
    match value_to_match:
        case MyClass.class_var_1 as a1:
            reveal_type(a1, expected_text="Never")
            reveal_type(value_to_match, expected_text="Never")


class CrossTypePattern:
    def __eq__(self, other: object) -> bool: ...


class CrossTypePatterns:
    value: ClassVar[CrossTypePattern]


def test_cross_type_value_pattern(value_to_match: str):
    match value_to_match:
        case CrossTypePatterns.value as a1:
            reveal_type(a1, expected_text="str")
            reveal_type(value_to_match, expected_text="str")


class NonComparablePattern:
    def __eq__(self, other: "NonComparablePattern") -> bool: ...


class NonComparablePatterns:
    value: ClassVar[NonComparablePattern]


def test_non_comparable_value_pattern(value_to_match: str):
    match value_to_match:
        case NonComparablePatterns.value as a1:
            reveal_type(a1, expected_text="Never")
            reveal_type(value_to_match, expected_text="Never")


class ReflectedEqSubject:
    def __eq__(self, other: object) -> bool: ...


class PlainToken:
    pass


class PlainTokens:
    value: ClassVar[PlainToken]


def test_reflected_eq_value_pattern(value_to_match: ReflectedEqSubject):
    match value_to_match:
        case PlainTokens.value as a1:
            reveal_type(a1, expected_text="ReflectedEqSubject")
            reveal_type(value_to_match, expected_text="ReflectedEqSubject")


def test_unrelated_value_pattern(value_to_match: set[int]):
    match value_to_match:
        case PlainTokens.value as a1:
            reveal_type(a1, expected_text="set[int]")


class FrozenSetPatterns:
    empty: ClassVar[frozenset[int]]


def test_builtin_cross_type_value_pattern(value_to_match: set[int]):
    match value_to_match:
        case FrozenSetPatterns.empty as a1:
            reveal_type(a1, expected_text="set[int]")


class EqBase:
    def __eq__(self, other: object) -> bool: ...


class EqDerived(EqBase):
    pass


class EqDerivedPatterns:
    value: ClassVar[EqDerived]


def test_related_custom_eq_value_pattern(value_to_match: EqBase):
    match value_to_match:
        case EqDerivedPatterns.value as a1:
            reveal_type(a1, expected_text="EqBase")
            reveal_type(value_to_match, expected_text="EqBase")


class PlainBase:
    pass


class PlainDerived(PlainBase):
    pass


class PlainDerivedPatterns:
    value: ClassVar[PlainDerived]


def test_related_identity_eq_value_pattern(value_to_match: PlainBase):
    match value_to_match:
        case PlainDerivedPatterns.value as a1:
            reveal_type(a1, expected_text="PlainDerived")


@final
class InstanceEqToken:
    def __init__(self) -> None:
        # Implicit equality ignores special methods assigned to an instance.
        self.__eq__: Callable[[object], bool] = lambda other: True


class InstanceEqPatterns:
    value: ClassVar[InstanceEqToken] = InstanceEqToken()


def test_instance_eq_value_pattern(value_to_match: InstanceEqToken | None) -> InstanceEqToken:
    match value_to_match:
        case InstanceEqPatterns.value as a1:
            reveal_type(a1, expected_text="InstanceEqToken")
            reveal_type(value_to_match, expected_text="InstanceEqToken")
            return a1
    return InstanceEqPatterns.value


@final
class IdentityClassA:
    # Comparing class objects must not use their instances' equality method.
    def __eq__(self, other: object) -> bool:
        return True

    @staticmethod
    def only_a() -> int:
        return 1


@final
class IdentityClassB:
    pass


class IdentityMeta(type):
    pass


@final
class IdentityClassC(metaclass=IdentityMeta):
    pass


class CustomEqMeta(type):
    def __eq__(cls, other: object) -> bool:
        return True


class InheritedEqMeta(CustomEqMeta):
    pass


@final
class CustomEqClass(metaclass=InheritedEqMeta):
    pass


class ClassPatterns:
    a = IdentityClassA
    c = IdentityClassC
    custom = CustomEqClass


def test_class_identity_value_pattern(value_to_match: type[IdentityClassA] | type[IdentityClassB]) -> int:
    match value_to_match:
        case ClassPatterns.a as a1:
            reveal_type(a1, expected_text="type[IdentityClassA]")
            reveal_type(value_to_match, expected_text="type[IdentityClassA]")
            return a1.only_a()
    return 0


def test_inherited_identity_value_pattern(value_to_match: type[IdentityClassB] | type[IdentityClassC]):
    match value_to_match:
        case ClassPatterns.c as a1:
            reveal_type(a1, expected_text="type[IdentityClassC]")
            reveal_type(value_to_match, expected_text="type[IdentityClassC]")


def test_custom_metaclass_value_pattern(value_to_match: type[IdentityClassB]) -> type[IdentityClassB]:
    match value_to_match:
        case ClassPatterns.custom as a1:
            reveal_type(a1, expected_text="type[IdentityClassB]")
            reveal_type(value_to_match, expected_text="type[IdentityClassB]")
            return a1
    return value_to_match


def test_reflected_metaclass_value_pattern(value_to_match: type[CustomEqClass]) -> type[CustomEqClass]:
    match value_to_match:
        case ClassPatterns.a as a1:
            reveal_type(a1, expected_text="type[CustomEqClass]")
            reveal_type(value_to_match, expected_text="type[CustomEqClass]")
            return a1
    return value_to_match


def test_unknown_metaclass_value_pattern(meta: Any):
    class UnknownMetaClass(metaclass=meta):
        pass

    class InheritedUnknownMetaClass(UnknownMetaClass):
        pass

    class Patterns:
        value = UnknownMetaClass
        inherited = InheritedUnknownMetaClass

    def inner(value_to_match: type[IdentityClassB]) -> type[IdentityClassB]:
        match value_to_match:
            case Patterns.value as a1:
                reveal_type(a1, expected_text="type[IdentityClassB]")
                reveal_type(value_to_match, expected_text="type[IdentityClassB]")
                return a1
            case Patterns.inherited as a2:
                reveal_type(a2, expected_text="type[IdentityClassB]")
                reveal_type(value_to_match, expected_text="type[IdentityClassB]")
                return a2
        return value_to_match

    def reflected(value_to_match: type[UnknownMetaClass]) -> type[UnknownMetaClass]:
        match value_to_match:
            case ClassPatterns.a as a1:
                reveal_type(a1, expected_text="type[UnknownMetaClass]")
                reveal_type(value_to_match, expected_text="type[UnknownMetaClass]")
                return a1
        return value_to_match


TEqBase = TypeVar("TEqBase", bound=EqBase)


def test_bound_typevar_value_pattern(value_to_match: TEqBase) -> TEqBase:
    match value_to_match:
        case EqDerivedPatterns.value as a1:
            reveal_type(a1, expected_text="TEqBase@test_bound_typevar_value_pattern")
            return a1
    return value_to_match


TInt = TypeVar("TInt", bound=MyEnum1)


def test_union(value_to_match: TInt | MyEnum1) -> TInt | MyEnum1:
    match value_to_match:
        case MyEnum1.V1 as a1:
            reveal_type(a1, expected_text="Literal[MyEnum1.V1]")
            reveal_type(value_to_match, expected_text="Literal[MyEnum1.V1]")

    return value_to_match


class MyEnum2(Enum):
    V1 = 0
    V2 = 1


def test_multiple_enums(x: MyEnum2 | MyEnum1):
    match x:
        case MyEnum1.V1 | MyEnum1.V2 | MyEnum2.V1:
            return

    reveal_type(x, expected_text="Literal[MyEnum2.V2]")


class Medal(Enum):
    gold = 1
    silver = 2
    bronze = 3


class Color(Enum):
    red = 1
    blue = 2
    green = 3


def test_enum_narrowing(m: Medal | Color | int):
    match m:
        case Medal.gold as a1:
            reveal_type(a1, expected_text="Literal[Medal.gold]")
            reveal_type(m, expected_text="Literal[Medal.gold]")

        case Medal.silver as b1:
            reveal_type(b1, expected_text="Literal[Medal.silver]")
            reveal_type(m, expected_text="Literal[Medal.silver]")

        case Color() as c1:
            reveal_type(c1, expected_text="Color")
            reveal_type(m, expected_text="Color")

        case d1:
            reveal_type(d1, expected_text="int | Literal[Medal.bronze]")
            reveal_type(m, expected_text="int | Literal[Medal.bronze]")


@dataclass
class DC1:
    a: Annotated[Color, str]


def test_enum_narrowing_with_annotated(subj: DC1) -> None:
    match subj.a:
        case Color.red:
            pass
        case Color.blue:
            pass
        case x:
            reveal_type(x, expected_text="Literal[Color.green]")


class Foo(Enum):
    bar = auto()

    def __str__(self) -> str:
        match self:
            case Foo.bar:
                return "bar"

            case x:
                reveal_type(x, expected_text="Never")


class Numbers:
    ZERO = 0.0
    ONE = 1
    INFINITY = float("inf")


def test_enum_narrowing_with_inf(subj: float):
    match subj:
        case Numbers.ONE:
            reveal_type(subj, expected_text="Literal[1]")
        case Numbers.INFINITY:
            reveal_type(subj, expected_text="float")
        case Numbers.ZERO:
            reveal_type(subj, expected_text="float")
        case f:
            reveal_type(subj, expected_text="float")


@dataclass
class DC2:
    a: Literal[False]


def test_bool_expansion(subj: bool):
    match subj:
        case DC2.a:
            reveal_type(subj, expected_text="Literal[False]")

        case x:
            reveal_type(subj, expected_text="Literal[True]")


def test_never_value_pattern(subj: object):
    result = None
    match subj:
        case typing_extensions.Never as a1:
            reveal_type(a1, expected_text="type[Never]")
            result = a1
        case typing.NoReturn as a2:
            reveal_type(a2, expected_text="type[NoReturn]")
            result = a2
    reveal_type(result, expected_text="type[Never] | type[NoReturn] | None")


def test_never_value_pattern_unrelated(subj: PlainToken, form: typing._SpecialForm):
    match subj:
        case typing.NoReturn as a1:
            reveal_type(a1, expected_text="PlainToken")
    match form:
        case typing_extensions.Never as a2:
            reveal_type(a2, expected_text="_SpecialForm")


class EnumTokens:
    value: ClassVar[MyEnum1]


def test_unrelated_identity_eq_value_pattern(subj: PlainBase, final_subj: IdentityClassB):
    result = None
    match subj:
        case PlainTokens.value as a1:
            reveal_type(a1, expected_text="PlainBase")
    match final_subj:
        case EnumTokens.value:
            result = final_subj
    reveal_type(result, expected_text="None")


def test_unrelated_identity_eq_non_final_value_pattern(subj: IdentityClassB):
    match subj:
        case PlainTokens.value as a1:
            reveal_type(a1, expected_text="IdentityClassB")
