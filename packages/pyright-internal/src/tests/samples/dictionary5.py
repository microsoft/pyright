# This sample tests that union-typed collection literals preserve diagnostics
# when evaluated inside speculative contexts that allow diagnostics (such as
# callable union branches).

from collections.abc import Callable
from typing import TypeVar, cast, overload

T = TypeVar("T")


def build(cls: type[T] | None = None) -> T:
    return cls() if cls is not None else cast(T, [])


def check_set(
    f: Callable[[set[list[int]] | None], None] | Callable[[set[object]], None],
) -> None:
    # This should generate a reportUnhashable error.
    f({build()})


def check_dict(
    f: Callable[[dict[list[int], int] | None], None]
    | Callable[[dict[object, int]], None],
) -> None:
    # This should generate a reportUnhashable error.
    f({build(): 1})


def check_hashable_control(
    f: Callable[[set[tuple[int, ...]] | None], None] | Callable[[set[object]], None],
    g: Callable[[dict[tuple[int, ...], int] | None], None]
    | Callable[[dict[object, int]], None],
) -> None:
    f({build()})
    g({build(): 1})


@overload
def overloaded(x: set[list[int]] | None, y: str) -> str: ...
@overload
def overloaded(x: set[tuple[int, ...]] | None, y: int) -> int: ...
def overloaded(x: object, y: object) -> object:
    return y


def check_overload_control() -> None:
    # Unsuccessful first overload must not leak diagnostics.
    res = overloaded({build()}, 1)
    reveal_type(res, expected_text="int")
