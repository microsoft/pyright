# This sample tests overload implementation compatibility for variadic
# parameter lists.

# pyright: reportOverlappingOverload=false

from typing import Any, Callable, Literal, ParamSpec, TypeVarTuple, overload


class Base:
    @overload
    def get(self, key: str) -> Any: ...

    @overload
    def get(self, *keys: str) -> Any: ...

    # This should generate an error because the second overload allows no keys.
    def get(self, key: str, *keys: str) -> Any: ...


class Derived(Base):
    # This should continue to generate an override error. The issue does not
    # require suppressing truthful diagnostics on subclasses.
    def get(self, key: str, *keys: str) -> Any: ...


class IncompatibleDerived(Base):
    # This should generate an additional override error for incompatible types,
    # even though the base implementation is itself invalid.
    def get(self, key: int, *keys: int) -> Any: ...


@overload
def with_default(key: str) -> Any: ...


@overload
def with_default(*keys: str) -> Any: ...


def with_default(key: str = "", *keys: str) -> Any: ...


@overload
def keyword_only(*values: int, flag: bool) -> int: ...


@overload
def keyword_only(*values: str, flag: bool) -> str: ...


def keyword_only(*values: int | str, flag: bool) -> int | str: ...


P = ParamSpec("P")


@overload
def paramspec(func: Callable[P, int], *args: P.args, **kwargs: P.kwargs) -> int: ...


@overload
def paramspec(func: None, *args: Any, **kwargs: Any) -> None: ...


def paramspec(
    func: Callable[P, int] | None, *args: P.args, **kwargs: P.kwargs
) -> int | None: ...


Ts = TypeVarTuple("Ts")


@overload
def variadic_tuple() -> tuple[()]: ...


@overload
def variadic_tuple(*values: *tuple[*Ts]) -> tuple[*Ts]: ...


def variadic_tuple(*values: *tuple[*Ts]) -> tuple[*Ts]: ...


# Gradual (*args: Any, **kwargs: Any) overload is consistent with stricter impl.
@overload
def gradual_ok(ds: object, *args: Any, x: int | None = None, **kwargs: Any) -> int: ...


@overload
def gradual_ok(
    ds: object, *args: Any, x: int | None = None, col: str, **kwargs: Any
) -> str: ...


def gradual_ok(ds: object, x: int, **kwargs: Any) -> int | str:
    return x


# Lone *args: Any without **kwargs: Any is not a gradual callable form.
@overload
def lone_any_args(mode: Literal["a"], *xs: Any) -> int: ...


@overload
def lone_any_args(mode: Literal["b"], x: int) -> int: ...


# This should generate an error because overload 1 allows no x.
def lone_any_args(mode: str, x: int, *xs: Any) -> int:
    return x


# Unpacked tuple with required trailing element guarantees >= 1 argument.
@overload
def trailing_required_ok(*xs: *tuple[*tuple[int, ...], int]) -> int: ...


@overload
def trailing_required_ok(*xs: *tuple[*tuple[str, ...], str]) -> str: ...


def trailing_required_ok(x: int | str, /, *xs: int | str) -> int | str:
    return x


# Unpacked tuple with 1 required trailing element cannot satisfy 2 required params.
@overload
def trailing_required_too_few(*xs: *tuple[*tuple[int, ...], int]) -> int: ...


@overload
def trailing_required_too_few(x: str, y: int, /) -> str: ...


# This should generate an error because overload 1 guarantees only 1 argument.
def trailing_required_too_few(x: int | str, y: int, /, *xs: int) -> int | str:
    return x


# Leading + trailing required elements guarantee >= 2 arguments.
@overload
def lead_and_trail_ok(*xs: *tuple[str, *tuple[int, ...], int]) -> int: ...


@overload
def lead_and_trail_ok(s: str, x: str, /) -> str: ...


def lead_and_trail_ok(s: str, x: int | str, /, *xs: int) -> int | str:
    return x


# TypeVarTuple with required trailing element guarantees >= 1 argument.
@overload
def tvt_trailing_ok(*xs: *tuple[*Ts, int]) -> int: ...


@overload
def tvt_trailing_ok(x: str, /) -> str: ...


def tvt_trailing_ok(x: Any, /, *xs: Any) -> int | str:
    return 1


# Bare *Ts can bind to an empty tuple and cannot satisfy a required param.
@overload
def tvt_empty_err(x: int, /) -> tuple[()]: ...


@overload
def tvt_empty_err(*xs: *Ts) -> tuple[*Ts]: ...


# This should generate an error because Ts can be empty.
def tvt_empty_err(x: int, /, *xs: *Ts) -> tuple[*Ts]:
    return xs

