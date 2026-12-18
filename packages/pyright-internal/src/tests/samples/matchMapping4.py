# This sample tests literal-key mappings against explicitly typed extra items.

from typing import Literal, Never, ReadOnly, TypedDict


class WithExtra(TypedDict, extra_items=str):
    count: int


class Nested(TypedDict, extra_items=ReadOnly[object]):
    pass


class WithLiteral(TypedDict, extra_items=Literal["one", "two"]):
    pass


class Closed(TypedDict, extra_items=Never):
    count: int


def capture(subject: WithExtra):
    match subject:
        case {"kind": name, "count": count}:
            reveal_type(name, expected_text="str")
            reveal_type(count, expected_text="int")
        case _:
            reveal_type(subject, expected_text="WithExtra")


def nested(subject: Nested):
    match subject:
        case {"code": int() as code}:
            reveal_type(code, expected_text="int")


def literal(subject: WithLiteral):
    match subject:
        case {"kind": "one" as name}:
            reveal_type(name, expected_text="Literal['one']")
        case _:
            reveal_type(subject, expected_text="WithLiteral")


def closed(subject: Closed):
    match subject:
        case {"missing": _}:
            reveal_type(subject, expected_text="Never")
        case {"count": count}:
            reveal_type(count, expected_text="int")
