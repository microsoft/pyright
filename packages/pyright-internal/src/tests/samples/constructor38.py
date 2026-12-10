# This sample tests constructor evaluation in recursive unannotated functions
# as well as annotated functions using __new__/__init__ fast paths.

from typing import Any, NamedTuple, Self


def conv(val: Any):
    if val is None:
        return None
    elif isinstance(val, slice):
        # This should generate an error because conv(val.start) is not None.
        return slice(conv(val.start), conv(val.stop), conv(val.step))
    else:
        return val


reveal_type(conv(1), expected_text="slice[Any, slice[Any, Any, Any] | Any | None, Any] | Any | None")


class NodeId(NamedTuple):
    id: str
    pkg: str


def intermediate_repr(sym: Any):
    if isinstance(sym, (list, tuple)):
        return tuple(intermediate_repr(a) for a in sym)
    if sym == "node":
        return NodeId(id=intermediate_repr(sym), pkg=intermediate_repr(sym))
    return "s"


reveal_type(intermediate_repr([]), expected_text="tuple[Unknown, ...] | NodeId | Literal['s']")


class WithDefaultNewAndInit:
    def __new__(cls, *args: Any, **kwargs: Any) -> Self:
        return super().__new__(cls)

    def __init__(self, x: int) -> None:
        self.x = x


def f_init(x: Any):
    if x:
        return WithDefaultNewAndInit(f_init(0))
    return "s"


y = f_init(1)
reveal_type(y, expected_text="WithDefaultNewAndInit | Literal['s']")


def annotated_controls(items: list[int]) -> None:
    t = tuple(items)
    reveal_type(t, expected_text="tuple[int, ...]")

    c_ok = WithDefaultNewAndInit(1)
    reveal_type(c_ok, expected_text="WithDefaultNewAndInit")

    # This should generate an error.
    WithDefaultNewAndInit("bad")
