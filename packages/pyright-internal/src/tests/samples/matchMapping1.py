# This sample tests type checking for match statements (as
# described in PEP 634) that contain mapping patterns.

from enum import Enum
from typing import Any, Callable, Literal, TypedDict, TypeVar

from typing_extensions import NotRequired  # pyright: ignore[reportMissingModuleSource]


def test_unknown(value_to_match):
    match value_to_match:
        case {"hello": a1, **a2}:
            reveal_type(a1, expected_text="Unknown")
            reveal_type(a2, expected_text="dict[Unknown, Unknown]")
            reveal_type(value_to_match, expected_text="Unknown")


def test_object(value_to_match: object):
    match value_to_match:
        case {"hello": a1, **a2}:
            reveal_type(a1, expected_text="Unknown")
            reveal_type(a2, expected_text="dict[Unknown, Unknown]")
            reveal_type(value_to_match, expected_text="object")


def test_dict(value_to_match: dict[str | int, str | int]):
    match value_to_match:
        case {1: a1}:
            reveal_type(a1, expected_text="str | int")
            reveal_type(value_to_match, expected_text="dict[str | int, str | int]")

        case {"hi": b1, "hi2": b2, **b3}:
            reveal_type(b1, expected_text="str | int")
            reveal_type(b2, expected_text="str | int")
            reveal_type(b3, expected_text="dict[str | int, str | int]")
            reveal_type(value_to_match, expected_text="dict[str | int, str | int]")

        case {None: c1}:
            reveal_type(c1, expected_text="Never")
            reveal_type(value_to_match, expected_text="Never")


class Movie(TypedDict):
    title: str
    release_year: int
    gross_earnings: float


class MovieInfo:
    field_of_interest: Literal["release_year", "gross_earnings"]


def test_typed_dict(value_to_match: Movie):
    match value_to_match:
        case {"title": a1, "release_year": a2, **a3}:
            reveal_type(a1, expected_text="str")
            reveal_type(a2, expected_text="int")
            reveal_type(a3, expected_text="dict[str, object]")
            reveal_type(value_to_match, expected_text="Movie")

        case {3: b1, "title": b2}:
            reveal_type(b1, expected_text="Never")
            reveal_type(b2, expected_text="Never")
            reveal_type(value_to_match, expected_text="Never")

        case {"director": c1}:
            reveal_type(c1, expected_text="Never")
            reveal_type(value_to_match, expected_text="Never")

        case {MovieInfo.field_of_interest: d1}:
            reveal_type(d1, expected_text="int | float")
            reveal_type(value_to_match, expected_text="Movie")


def test_union1(value_to_match: dict[str | int, str | int] | Movie | str):
    match value_to_match:
        case {3: a1}:
            reveal_type(a1, expected_text="str | int")
            reveal_type(value_to_match, expected_text="dict[str | int, str | int]")

        case {"gross_earnings": b1}:
            reveal_type(b1, expected_text="str | int | float")
            reveal_type(
                value_to_match, expected_text="dict[str | int, str | int] | Movie"
            )


def test_union2(value_to_match: dict[int, int] | Movie | str):
    match value_to_match:
        case {**kw}:
            reveal_type(kw, expected_text="dict[int | str, int | object]")
            reveal_type(value_to_match, expected_text="dict[int, int] | Movie")

        case x:
            reveal_type(x, expected_text="str")


class IntValue(TypedDict):
    type: Literal["Int"]
    int_value: int


class StrValue(TypedDict):
    type: Literal["Str"]
    str_value: str


class ComplexValue(TypedDict):
    type: NotRequired[Literal["Complex"]]
    complex_value: complex


def test_negative_narrowing1(value: IntValue | StrValue | ComplexValue | int) -> None:
    match value:
        case {"type": "Int"}:
            reveal_type(value, expected_text="IntValue")
        case {"type": "Str" | "Complex"}:
            reveal_type(value, expected_text="StrValue | ComplexValue")
        case _:
            reveal_type(value, expected_text="ComplexValue | int")


def test_negative_narrowing2(value: StrValue | ComplexValue) -> None:
    if "type" not in value:
        raise

    match value:
        case {"type": "Str"}:
            reveal_type(value, expected_text="StrValue")
        case {"type": "Complex"}:
            reveal_type(value, expected_text="ComplexValue")
        case _:
            reveal_type(value, expected_text="Never")


class TD1(TypedDict):
    v1: NotRequired[int]
    v2: NotRequired[int]
    v3: NotRequired[int]


def test_not_required_narrowing(subj: TD1) -> None:
    match subj:
        case {"v1": _}:
            print(subj["v1"])

            # This should generate an error.
            print(subj["v2"])

        case {"v2": 1, "v3": 2}:
            # This should generate an error.
            print(subj["v1"])


            print(subj["v2"])
            print(subj["v3"])


def test_empty_pattern_union(value_to_match: dict[str, int] | int) -> None:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="dict[str, int]")
        case _:
            reveal_type(value_to_match, expected_text="int")


class Empty(TypedDict):
    pass


def test_empty_pattern_typed_dict(value_to_match: Empty | int) -> None:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="Empty")
        case _:
            reveal_type(value_to_match, expected_text="int")


def test_empty_pattern_typed_dict_mixed(value_to_match: Empty | tuple[str, ...] | None) -> None:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="Empty")
        case _:
            reveal_type(value_to_match, expected_text="tuple[str, ...] | None")


def test_empty_pattern_nonmapping(value_to_match: dict[str, int] | tuple[str, ...]) -> None:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="dict[str, int]")
        case _:
            reveal_type(value_to_match, expected_text="tuple[str, ...]")


def test_empty_pattern_any(value_to_match: dict[str, int] | Any) -> None:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="dict[str, int] | Any")
        case _:
            reveal_type(value_to_match, expected_text="Any")


def test_empty_pattern_object(value_to_match: dict[str, int] | object) -> None:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="dict[str, int] | object")
        case _:
            reveal_type(value_to_match, expected_text="object")


def test_empty_pattern_non_mapping_callable(value_to_match: Callable[[], int]) -> None:
    match value_to_match:
        case {}:
            pass
        case _:
            reveal_type(value_to_match, expected_text="() -> int")
            wrong: str = value_to_match()


def test_empty_pattern_non_mapping_class(value_to_match: type[int]) -> None:
    match value_to_match:
        case {}:
            pass
        case _:
            reveal_type(value_to_match, expected_text="type[int]")
            wrong: str = value_to_match()


T = TypeVar("T")
C = TypeVar("C", dict[str, int], int)


def test_empty_pattern_unconstrained_type_var(value_to_match: T) -> T:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="T@test_empty_pattern_unconstrained_type_var")
            wrong: str = 123
        case _:
            reveal_type(value_to_match, expected_text="T@test_empty_pattern_unconstrained_type_var")
    return value_to_match


def test_empty_pattern_constrained_type_var(value_to_match: C) -> C:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="C@test_empty_pattern_constrained_type_var")
            wrong: str = 123
        case _:
            reveal_type(value_to_match, expected_text="C@test_empty_pattern_constrained_type_var")
            wrong: str = 123
    return value_to_match


class EmptyPatternBase:
    pass


class AlsoMapping(EmptyPatternBase, dict[str, str]):
    pass


def test_empty_pattern_base_with_mapping_subclass(value_to_match: EmptyPatternBase) -> int:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="EmptyPatternBase")
            # This should generate an error because AlsoMapping() enters this branch.
            return "not an int"
        case _:
            reveal_type(value_to_match, expected_text="EmptyPatternBase")
            return 0


def test_empty_pattern_base_or_dict(value_to_match: EmptyPatternBase | dict[str, int]) -> int:
    match value_to_match:
        case {}:
            reveal_type(value_to_match, expected_text="EmptyPatternBase | dict[str, int]")
            # This should generate an error because AlsoMapping() enters this branch.
            return "not an int"
        case _:
            reveal_type(value_to_match, expected_text="EmptyPatternBase")
            return 0


class MsgA(TypedDict):
    v: Literal[1]
    kind: Literal["a"]
    data_a: int


class MsgB(TypedDict):
    v: Literal[1]
    kind: Literal["b"]
    data_b: str


def test_negative_narrowing3(msg: MsgA | MsgB) -> None:
    match msg:
        case {"v": 1, "kind": "a"}:
            reveal_type(msg, expected_text="MsgA")
        case _:
            reveal_type(msg, expected_text="MsgB")


class Color(Enum):
    RED = 1
    BLUE = 2


class RedMsg(TypedDict):
    color: Literal[Color.RED]


class BlueMsg(TypedDict):
    color: Literal[Color.BLUE]


def test_value_pattern_negative_narrowing(msg: RedMsg | BlueMsg) -> None:
    match msg:
        case {"color": Color.RED}:
            reveal_type(msg, expected_text="RedMsg")
        case _:
            reveal_type(msg, expected_text="RedMsg | BlueMsg")


def test_capture_pattern_negative_narrowing(msg: MsgA | MsgB) -> None:
    match msg:
        case {"v": 1, "kind": x}:
            reveal_type(msg, expected_text="MsgA | MsgB")
            reveal_type(x, expected_text="Literal['a', 'b']")
        case _:
            reveal_type(msg, expected_text="Never")


class UnionFieldA(TypedDict):
    kind: Literal["a"]
    payload: str | int


class UnionFieldB(TypedDict):
    kind: Literal["b"]
    payload: str | int


def test_capture_union_field_negative_narrowing(msg: UnionFieldA | UnionFieldB) -> None:
    match msg:
        case {"kind": "a", "payload": p}:
            reveal_type(msg, expected_text="UnionFieldA")
        case _:
            reveal_type(msg, expected_text="UnionFieldB")


def test_expand_entry_negative_narrowing(msg: MsgA | MsgB) -> None:
    match msg:
        case {"v": 1, "kind": "a", **rest}:
            reveal_type(msg, expected_text="MsgA")
        case _:
            reveal_type(msg, expected_text="MsgB")


class Reading(TypedDict):
    kind: Literal["reading"]
    value: float


def test_non_literal_field_negative_narrowing(msg: Reading | None) -> None:
    match msg:
        case {"kind": "reading", "value": 1.5}:
            reveal_type(msg, expected_text="Reading")
        case _:
            reveal_type(msg, expected_text="Reading | None")
