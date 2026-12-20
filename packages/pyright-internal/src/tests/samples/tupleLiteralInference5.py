# This sample tests that "and" and "or" evaluate an operand indexed from a
# tuple expression by the literal type of the indexed entry.
from typing import Literal, assert_type


def string_and() -> None:
    value = (("a",),)[0][0]
    result = value and "b"
    row = (result,)
    rows = [row]
    assert_type(result, Literal["b"])
    assert_type(rows, list[tuple[Literal["b"]]])
    assert_type(value, str)


def empty_string_or() -> None:
    value = (("",),)[0][0]
    result = value or "b"
    row = (result,)
    rows = [row]
    assert_type(result, Literal["b"])
    assert_type(rows, list[tuple[Literal["b"]]])
    assert_type(value, Literal[""])


def number_and() -> None:
    value = ((1,),)[0][0]
    result = value and 2
    row = (result,)
    rows = [row]
    assert_type(result, Literal[2])
    assert_type(rows, list[tuple[Literal[2]]])
    assert_type(value, int)


def zero_or() -> None:
    value = ((0,),)[0][0]
    result = value or 2
    row = (result,)
    rows = [row]
    assert_type(result, Literal[2])
    assert_type(rows, list[tuple[Literal[2]]])
    assert_type(value, Literal[0])


def conditional_control() -> None:
    value = (("a",),)[0][0]
    result = "b" if value else ""
    row = (result,)
    rows = [row]
    assert_type(rows, list[tuple[Literal["", "b"]]])
    rows.append(("",))


def unmarked_control(value: str) -> None:
    result = value and "b"
    row = (result,)
    rows = [row]
    assert_type(rows, list[tuple[Literal["", "b"]]])
    rows.append(("",))


def selected_operand_control() -> None:
    value = ((1,),)[0]
    result = True and value
    assert_type(result, tuple[Literal[1]])
    rows = [result]
    assert_type(rows, list[tuple[int]])
    rows.append((2,))


def annotated_control(value: Literal["a"]) -> None:
    result = value and "b"
    row = (result,)
    rows = [row]
    assert_type(rows, list[tuple[Literal["b"]]])
    rows.append(("",))  # This should generate an argument-type error.


def independent_guard_control(value: str) -> None:
    assert type(value) is str
    if value == "a":
        result = value and "b"
        row = (result,)
        rows = [row]
        assert_type(rows, list[tuple[Literal["b"]]])
        rows.append(("",))  # This should generate an argument-type error.
