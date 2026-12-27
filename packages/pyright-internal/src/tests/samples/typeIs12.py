# This sample tests TypeIs narrowing with TypedDict types.

from collections.abc import Mapping
from typing import Literal, TypedDict, TypeIs


class A(TypedDict):
    tag: Literal[True]
    a_val: int


class B(TypedDict):
    tag: Literal[False]
    b_val: str


def is_A(x: A | B) -> TypeIs[A]:
    return x["tag"]


def f_union(x: A | B) -> None:
    if is_A(x):
        reveal_type(x, expected_text="A")
        # This should generate an error because "b_val" is not a key of A.
        _ = x["b_val"]
    else:
        reveal_type(x, expected_text="B")


def only_A(x: A) -> None:
    if is_A(x):
        reveal_type(x, expected_text="A")
    else:
        reveal_type(x, expected_text="Never")  # unreachable


class BaseTD(TypedDict):
    x: int


class SubTD(BaseTD):
    y: str


def is_sub(x: BaseTD) -> TypeIs[SubTD]:
    return "y" in x


def is_base(x: object) -> TypeIs[BaseTD]:
    return isinstance(x, dict) and "x" in x


def f_inheritance_down(x: BaseTD) -> None:
    if is_sub(x):
        reveal_type(x, expected_text="SubTD")
    else:
        reveal_type(x, expected_text="BaseTD")


def f_inheritance_up(x: SubTD) -> None:
    if is_base(x):
        reveal_type(x, expected_text="SubTD")
    else:
        reveal_type(x, expected_text="Never")  # unreachable


def is_mapping_obj(x: object) -> TypeIs[Mapping[str, object]]:
    return isinstance(x, Mapping)


def f_mapping_obj(x: A | int) -> None:
    if is_mapping_obj(x):
        reveal_type(x, expected_text="A")
    else:
        reveal_type(x, expected_text="int")


class ClosedStr(TypedDict, closed=True):
    name: str


def is_mapping_int(x: object) -> TypeIs[Mapping[str, int]]:
    return isinstance(x, Mapping) and all(isinstance(v, int) for v in x.values())


def f_closed_mapping_soundness(x: ClosedStr | int) -> None:
    if is_mapping_int(x):
        reveal_type(
            x,
            expected_text="<subclass of ClosedStr and Mapping[str, int]> | <subclass of int and Mapping[str, int]>",
        )
    else:
        reveal_type(x, expected_text="ClosedStr | int")


def is_dict_int(x: object) -> TypeIs[dict[str, int]]:
    return isinstance(x, dict) and all(isinstance(v, int) for v in x.values())


def f_dict_int_soundness(x: A | int) -> None:
    if is_dict_int(x):
        reveal_type(x, expected_text="<subclass of A and dict[str, int]>")
    else:
        reveal_type(x, expected_text="A | int")


class Box[T](TypedDict):
    val: T


def is_int_box(x: Box[int] | Box[str]) -> TypeIs[Box[int]]:
    return isinstance(x["val"], int)


def f_generic(x: Box[int] | Box[str]) -> None:
    if is_int_box(x):
        reveal_type(x, expected_text="Box[int]")
    else:
        reveal_type(x, expected_text="Box[str]")


# This should generate an error because A is not assignable to B.
def invalid_guard(x: B) -> TypeIs[A]:
    return False


def f_isinstance_control(x: A | int) -> None:
    if isinstance(x, dict):
        reveal_type(x, expected_text="A")
    else:
        reveal_type(x, expected_text="int")
