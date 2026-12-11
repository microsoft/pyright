# This sample tests recursive TypeVar lower-bound constraints in non-invariant
# vs. invariant and overload-consistency contexts (see #10187 and #12170).

from collections.abc import Callable
from typing import Protocol, overload


def func1[A](a: Callable[[A, A], None]) -> None: ...
def func1_ret[A](a: Callable[[A, A], None]) -> A: ...
def func2[B](a: B, c: Callable[[B], None]) -> None: ...


# Valid: A <: B and A <: Callable[[B], None] has finite solutions (e.g. B = object).
func1(func2)
r1 = func1_ret(func2)
reveal_type(r1, expected_text="(object) -> None")
r1(1)
r1("a")


# Valid in reversed parameter order as well.
def func2_rev[B](c: Callable[[B], None], a: B) -> None: ...


func1(func2_rev)
r1_rev = func1_ret(func2_rev)
reveal_type(r1_rev, expected_text="(object) -> None")


# Invalid: B is bounded by int, so Callable[[B], None] cannot be assigned to B.
def func2_bound_int[B: int](a: B, c: Callable[[B], None]) -> None: ...


# This should generate an error.
func1(func2_bound_int)


# Valid: contravariant protocol type argument (Consumer[B] <: B with B = object).
class Consumer[T](Protocol):
    def accept(self, x: T) -> None: ...


def func2_consumer[B](a: B, c: Consumer[B]) -> None: ...


func1(func2_consumer)
r2 = func1_ret(func2_consumer)
reveal_type(r2, expected_text="Consumer[object]")


# Invalid: invariant cycle B = list[B] has no finite solution.
def inv1[A](a: Callable[[list[A], list[A]], None]) -> None: ...
def inv2[B](a: list[B], c: list[list[B]]) -> None: ...


# This should generate an error.
inv1(inv2)


# Invalid: overload 2's V is caller-chosen, so returning Callable[[V], list[V]]
# for str overlaps overload 2 incompatibly.
@overload
# This should generate an error.
def ov_func[V](x: str) -> Callable[[V], list[V]]: ...
@overload
def ov_func[V](x: object) -> Callable[[V], V]: ...
def ov_func(x: object) -> Callable[..., object]: ...


# Control: non-cyclic higher-order generic call.
def func3[B](a: B, c: B) -> None: ...


func1(func3)
