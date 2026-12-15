# This sample tests that distinct Enum classes with the same full name and
# member name do not collide in literal union fast-path lookups.

# pyright: reportRedeclaration=none

from enum import Enum
from typing import Literal, assert_never, overload


class Status(Enum):
    OK = 1
    ERR = 2


StatusA = Status
StatusAUnion = Literal[Status.OK, Status.ERR]


class Status(Enum):
    OK = 1
    WARN = 3


StatusB = Status


def consume(s: StatusAUnion) -> int:
    if s is StatusA.OK:
        return 1
    if s is StatusA.ERR:
        return 2
    assert_never(s)


@overload
def dispatch(s: StatusAUnion) -> int: ...
@overload
def dispatch(s: Literal[StatusB.OK, StatusB.WARN]) -> str: ...
def dispatch(s: object) -> int | str:
    return 0


def check(b: Literal[StatusB.OK]) -> None:
    # This should generate an error.
    x: StatusAUnion = b
    # This should generate an error.
    consume(b)
    reveal_type(dispatch(b), expected_text="str")
