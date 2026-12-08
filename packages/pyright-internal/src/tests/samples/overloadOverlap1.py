# This sample tests the type checker's detection of overlapping
# overload declarations.

from typing import (
    Any,
    AnyStr,
    Callable,
    Concatenate,
    Generic,
    Literal,
    ParamSpec,
    Protocol,
    Sequence,
    TypeVar,
    overload,
)

_T1 = TypeVar("_T1")
_T2 = TypeVar("_T2")
_P = ParamSpec("_P")


@overload
def func1(a: float, b: float | None, c: bool | None = None) -> int: ...


# This should generate an error because the overload is obscured.
@overload
def func1(a: int, b: int) -> int: ...


@overload
def func1(a: int, b: int, *, named: int = 3) -> int: ...


# This should generate an error because the overload is obscured.
@overload
def func1(a: int, b: int, *, named: int) -> int: ...


@overload
def func1(a: complex, b: int) -> int: ...


def func1(*args: Any, **kwargs: Any) -> Any:
    pass


@overload
def func2(a: int, b: Any) -> int:
    """Overload"""


# This should generate an error because the overload is obscured.
@overload
def func2(a: int, b: int) -> int:
    """Overload"""


def func2(*args: Any, **kwargs: Any) -> Any:
    pass


@overload
def func3(a: int, b: int) -> int: ...


@overload
def func3(a: int, b: int, **c: Any) -> int: ...


@overload
def func3(a: int, b: Any) -> int: ...


def func3(*args: Any, **kwargs: Any) -> Any:
    pass


@overload
def func4(a: int, *, c: int, b: int) -> int: ...


# This should generate an error because the overload is obscured.
@overload
def func4(a: int, *, b: int, c: int) -> int: ...


def func4(*args: Any, **kwargs: Any) -> Any:
    pass


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func5(a: int, b: int) -> int: ...


@overload
def func5(a: float, b: float = 3.4, *c: int, d: float = 4.5) -> str: ...


def func5(*args: Any, **kwargs: Any) -> Any:
    pass


class GenericClass(Generic[_T1, _T2]):
    @overload
    def method1(self, a: _T1, b: tuple[_T2, ...]) -> int: ...

    @overload
    def method1(self, a: _T1, b: tuple[Any, ...]) -> int: ...

    def method1(self, *args: Any, **kwargs: Any) -> Any: ...

    @overload
    def method2(self, a: _T2, b: int) -> int: ...

    @overload
    def method2(self, a: _T1, b: _T2) -> int: ...

    def method2(self, *args: Any, **kwargs: Any) -> Any:
        pass


class Parent: ...


class Child(Parent): ...


# Test 1: Literal subtype


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func10(x: Literal[3]) -> int: ...


@overload
def func10(x: int) -> str: ...


def func10(*args: Any, **kwargs: Any) -> Any:
    pass


# Test 2: Subclass subtype


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func11(x: Child) -> str: ...


@overload
def func11(x: Parent) -> int: ...


def func11(*args: Any, **kwargs: Any) -> Any:
    pass


# Test 3: Implicit subtype


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func12(x: int) -> str: ...


@overload
def func12(x: float) -> int: ...


def func12(*args: Any, **kwargs: Any) -> Any:
    pass


# Test 4: Union subtype


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func13(x: int) -> str: ...


@overload
def func13(x: int | str) -> int: ...


def func13(*args: Any, **kwargs: Any) -> Any:
    pass


# Test 5: non-matching keyword argument


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func14(x: int, *, cls: str, **kwargs: Any) -> int: ...


@overload
def func14(x: int, **kwargs: Any) -> str: ...


def func14(*args: Any, **kwargs: Any) -> Any:
    pass


# Test 6: non-matching keyword argument (shouldn't generate error)
@overload
def func15(cls: str, **kwargs: Any) -> int: ...


@overload
def func15(**kwargs: Any) -> str: ...


def func15(*args: Any, **kwargs: Any) -> Any:
    pass


@overload
def func16(var: None) -> list[Any]: ...


@overload
def func16(var: _T1) -> list[_T1]: ...


def func16(var: _T1 | None) -> list[_T1] | list[Any]: ...


@overload
def func17(a: int, b: list[int]) -> int: ...


@overload
def func17(a: int, b: list[_T1]) -> _T1: ...


def func17(*args: Any, **kwargs: Any) -> Any:
    pass


class ClassA(Generic[_T1]):
    @overload
    def __call__(self, f: _T1) -> _T1: ...

    @overload
    def __call__(self, f: _T1 | None) -> _T1: ...

    def __call__(self, f: _T1 | None) -> _T1: ...


class ClassB:
    @overload
    def method1(self, x: type[Any]) -> bool: ...

    @overload
    def method1(self, x: Any) -> str | bool: ...

    def method1(self, x: Any) -> Any: ...


class ClassC:
    @overload
    def method1(self, x: type) -> bool: ...

    @overload
    def method1(self, x: Any) -> str | bool: ...

    def method1(self, x: Any) -> Any: ...


@overload
def func18(s: Sequence[_T1], extra: Literal[False]) -> list[_T1]: ...


@overload
def func18(s: Sequence[_T1], extra: Literal[True]) -> list[_T1] | tuple[_T1]: ...


@overload
def func18(s: Sequence[_T1], extra: bool) -> list[_T1] | tuple[_T1]: ...


def func18(s: Sequence[_T1], extra: bool) -> list[_T1] | tuple[_T1]: ...


class DProto1(Protocol):
    def __radd__(self, other: Any, /) -> Any: ...


class DProto2(Protocol):
    def __radd__(self: _T1, other: Any, /) -> _T1: ...


@overload
def func19(a: Any, b: DProto2) -> DProto2: ...


@overload
def func19(a: Any, b: DProto1) -> Any: ...


def func19(a: Any, b: Any) -> Any:
    return a + b


AllStr = bytes | str


@overload
def func20(choices: AnyStr) -> AnyStr: ...


@overload
def func20(choices: AllStr) -> AllStr: ...


def func20(choices: AllStr) -> AllStr: ...


# This should generate an overlapping overload error.
@overload
def func21(self, p1: int | set[int], /) -> str: ...


@overload
def func21(self, p1: int | list[int], /) -> int: ...


def func21(self, p1: int | set[int] | list[int], /) -> str | int:
    return ""


@overload
def func22(self, p1: str | set[int], /) -> str: ...


@overload
def func22(self, p1: int | list[int], /) -> int: ...


def func22(self, p1: str | int | set[int] | list[int], /) -> str | int:
    return ""


@overload
def func23(f: Callable[Concatenate[_T1, _P], _T2]) -> int: ...


@overload
def func23(f: Callable[_P, _T2]) -> int: ...


def func23(f: Any) -> int:
    return 1


class E1: ...


TE1 = TypeVar("TE1", bound=E1)


class E2(E1, Generic[TE1]): ...


class E3(E1): ...


TE3 = TypeVar("TE3", bound=E3)


class E4(E1): ...


class ClassE(E2[E4], Generic[TE1]):
    @overload
    def unpack(self: "ClassE[E2[TE3]]") -> Sequence[TE3]: ...

    @overload
    def unpack(self) -> Sequence[Any]: ...

    def unpack(self) -> Sequence[Any]: ...


@overload
def func24(f: Callable[[int], str]) -> int: ...


@overload
def func24(f: Callable[[_T1], str]) -> float: ...


def func24(f: Any) -> Any:
    return f


_TInt = TypeVar("_TInt", bound=int)


@overload
def func25(val: _TInt) -> list[_TInt]: ...


@overload
def func25(val: str) -> int: ...


def func25(val: Any) -> Any: ...


@overload
def func26(val: _T1) -> list[_T1]: ...


# This should generate an error because it will never be used.
@overload
def func26(val: str) -> int: ...


def func26(val: Any) -> Any: ...


@overload
# This should generate an error because it is partially overlapping.
def func27(bar: None = ...) -> None: ...
@overload
def func27(bar: bool = ...) -> bool: ...
def func27(bar: bool | None = None) -> bool | None: ...


@overload
# This should generate an error because it is partially overlapping.
def func28(a: int, /, b: None = ...) -> None: ...
@overload
def func28(a: int, /) -> bool: ...
def func28(a: int, /, b: bool | None = None) -> bool | None: ...


class CBProto29(Protocol):
    def __call__(self, *args: Any) -> Any: ...


@overload
def func29(func: CBProto29) -> None: ...


@overload
def func29(func: Callable[..., Any]) -> None: ...


def func29(func: Any) -> None: ...


class CBProto30(Protocol):
    def __call__(self, *args: Any, **kwargs: Any) -> Any: ...


@overload
def func30(func: CBProto30) -> None: ...


@overload
# This should generate an error because this overload will never be used.
def func30(func: Callable[..., Any]) -> None: ...


def func30(func: Any) -> None: ...


@overload
# This should generate an error because of a partial overlap.
def func31(*args: Any, a: int = ...) -> int: ...
@overload
def func31(*args: Any, a: str = ...) -> str: ...
def func31(*args: Any, a: int | str = 0) -> int | str: ...


type NestedList[V] = V | list[V | NestedList[V]]


@overload
def func32[V](n: list[NestedList[V]]) -> list[V]: ...
@overload
def func32(n: list[NestedList[Any]]) -> list[Any]: ...
def func32(n: Any) -> Any: ...


@overload
def func33(a: int, /, *args: str) -> None: ...
@overload
def func33(*args: str) -> None: ...
def func33(*args: int | str) -> None: ...


@overload
def func34(fn: Callable[[], Any]) -> None: ...
@overload
def func34[**P](fn: Callable[P, Any]) -> None: ...
def func34(fn: ...) -> ...: ...


@overload
# This should generate an error because of a partial overlap.
def func35(a: int) -> int: ...
@overload
def func35(*args: int, **kwargs: bool) -> str: ...
def func35(*args: ..., **kwargs: ...) -> ...: ...


@overload
# This should generate an error because of a partial overlap.
def func36(a: int) -> int: ...
@overload
def func36(*args: int, a: bool = ...) -> str: ...
def func36(*args: ..., **kwargs: ...) -> ...: ...


# This should generate an error because the overload is overlapping
# in an unsafe way. A str argument typed as object matches overload 2, whose
# result is a generic callable, so calling it with an int is evaluated as int
# even though overload 1's implementation returns a list.
@overload
def func37[V](x: str) -> Callable[[V], list[V]]: ...
@overload
def func37[V](x: Any) -> Callable[[V], V]: ...
def func37(x: ...) -> ...: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func37_unrelated[V, X](x: str, y: X, z: X) -> tuple[Callable[[V], list[V]], X]: ...
@overload
def func37_unrelated[V, X](x: Any, y: X, z: X) -> tuple[Callable[[V], V], X]: ...
def func37_unrelated(x: ..., y: ..., z: ...) -> ...: ...


# This should generate an error. W would need to be list[object] and also
# a subtype of int.
@overload
def func37_unsat[V](x: str) -> tuple[Callable[[V], list[V]], Callable[[int], None]]: ...
@overload
def func37_unsat[W](x: Any) -> tuple[Callable[[W], W], Callable[[W], None]]: ...
def func37_unsat(x: ...) -> ...: ...


# This should generate an error. T in overload 2 is determined by the
# argument for y, so it can't be chosen to match overload 1.
@overload
def func37_param[V](x: str, y: object) -> Callable[[V], list[V]]: ...
@overload
def func37_param[T](x: Any, y: T) -> Callable[[T], T]: ...
def func37_param(x: ..., y: ...) -> ...: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func37_default[V = int](x: str) -> Callable[[V], list[V]]: ...
@overload
def func37_default[V](x: Any) -> Callable[[V], V]: ...
def func37_default(x: ...) -> ...: ...


# This should generate an error. W in overload 2 has a default, so callers
# of overload 2 see tuple[Callable[[int], int], int].
@overload
def func37_later_default[V](x: str) -> tuple[Callable[[V], list[V]], list[V]]: ...
@overload
def func37_later_default[W = int](x: object) -> tuple[Callable[[W], W], W]: ...
def func37_later_default(x: ...) -> ...: ...


class ClassA2[T]:
    # This should generate an error. T is a class type parameter, so it
    # can't be chosen to match overload 1.
    @overload
    def method1[V](self, x: str) -> Callable[[V], list[V]]: ...
    @overload
    def method1(self, x: Any) -> Callable[[T], T]: ...
    def method1(self, x: Any) -> Any: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func37_bound[V: int](x: str) -> Callable[[V], list[V]]: ...
@overload
def func37_bound[W](x: Any) -> Callable[[W], W]: ...
def func37_bound(x: ...) -> ...: ...


# This should generate an error. T would need to equal both object and
# list[object].
@overload
def func37_invariant[V](x: str) -> tuple[Callable[[V], None], Callable[[V], list[list[V]]], list[V]]: ...
@overload
def func37_invariant[T](x: Any) -> tuple[Callable[[T], None], Callable[[T], list[T]], list[T]]: ...
def func37_invariant(x: ...) -> ...: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func38[T](value: T, mode: Literal["wrap"] = "wrap") -> Callable[[T], list[T]]: ...
@overload
def func38[T](value: T, mode: Literal["id"] = ...) -> Callable[[T], T]: ...
def func38(value: object, mode: str = "wrap") -> Any: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func39[T](tag: str, value: T) -> Callable[[T], list[T]]: ...
@overload
def func39[T](tag: object, value: T) -> Callable[[T], T]: ...
def func39(tag: object, value: Any) -> Any: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func40(x: int, mode: Literal["a"] = "a") -> int: ...
@overload
def func40(x: object, mode: Literal["b"] = ...) -> str: ...
def func40(x: object, mode: str = "a") -> int | str: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func41(x: int, *, mode: Literal["a"] = "a") -> int: ...
@overload
def func41(x: object, *, mode: Literal["b"] = ...) -> str: ...
def func41(x: object, *, mode: str = "a") -> int | str: ...


class Identity42[T](Protocol):
    def __call__(self, value: T, /) -> T: ...


class Wrap42[T](Protocol):
    def __call__(self, value: T, /) -> list[T]: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func42[T](tag: str, value: T) -> Wrap42[T]: ...
@overload
def func42[T](tag: object, value: T) -> Identity42[T]: ...
def func42(tag: object, value: Any) -> Any: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func43[T: (int, str)](x: T, y: T, mode: Literal["a"] = "a") -> int: ...
@overload
def func43[T: (int, str)](x: T, y: T, mode: Literal["b"] = ...) -> str: ...
def func43(x: object, y: object, mode: str = "a") -> int | str: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func44[T: (int, str)](x: T, y: T, mode: Literal["a"] = "a") -> int: ...
@overload
def func44[S: (int, str), U: (int, str)](
    x: S, y: U, mode: Literal["b"] = ...
) -> str: ...
def func44(x: object, y: object, mode: str = "a") -> int | str: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func45[T](x: list[T], y: list[T], mode: Literal["a"] = "a") -> int: ...
@overload
def func45[T](x: list[T], y: list[T], mode: Literal["b"] = ...) -> str: ...
def func45(x: object, y: object, mode: str = "a") -> int | str: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func46[T](x: list[T], y: list[T], mode: Literal["a"] = "a") -> int: ...
@overload
def func46[S, U](x: list[S], y: list[U], mode: Literal["b"] = ...) -> str: ...
def func46(x: object, y: object, mode: str = "a") -> int | str: ...


class Identity47[T](Protocol):
    @property
    def call(self) -> Callable[[T], T]: ...


class Wrap47[T](Protocol):
    @property
    def call(self) -> Callable[[T], list[T]]: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func47[T](tag: str, value: T) -> Wrap47[T]: ...
@overload
def func47[T](tag: object, value: T) -> Identity47[T]: ...
def func47(tag: object, value: Any) -> Any: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func48(value: int, *, as_index: Literal[True] = True) -> int: ...
@overload
def func48(value: int, *, as_index: Literal[False] = False) -> str: ...
def func48(value: int, *, as_index: bool = True) -> int | str: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func49(x: int, mode: Literal["a"] = "a") -> int: ...
@overload
def func49(x: int, mode: Literal["b"] = "b") -> str: ...
def func49(x: int, mode: str = "a") -> int | str: ...


# This should generate an error because the overload is overlapping
# in an unsafe way (i.e. returns an incompatible type).
@overload
def func50[T](x: list[T], *, flag: Literal[False] = False) -> list[T]: ...
@overload
def func50[T](x: list[T], *, flag: Literal[True] = True) -> list[T | str]: ...
def func50(x: list[Any], *, flag: bool = False) -> list[Any]: ...


# This currently does not generate an error (matching 1.1.414 and mypy),
# although the overlap is unsafe: a call with a str tag matches
# both overloads with incompatible return types. This is a known false
# negative because the overlap check solves T in overload 2 freely.
@overload
def func51[T](tag: str, x: T) -> list[T]: ...
@overload
def func51[T](tag: object, x: T) -> T: ...
def func51(tag: object, x: Any) -> Any: ...


# This currently does not generate an error (matching 1.1.414 and mypy),
# although the overlap is unsafe: a call with a str tag matches
# both overloads with incompatible return types. This is a known false
# negative because the overlap check solves T in overload 2 freely.
@overload
def func52[T](tag: str, x: T) -> T | list[T]: ...
@overload
def func52[T](tag: object, x: T) -> T: ...
def func52(tag: object, x: Any) -> Any: ...


# This currently does not generate an error (matching 1.1.414 and mypy),
# although the overlap is unsafe: a call with a str tag matches
# both overloads with incompatible return types. This is a known false
# negative because the overlap check solves T in overload 2 freely.
@overload
def func53[A, B](tag: str, x: A, y: B) -> list[A | B]: ...
@overload
def func53[T](tag: object, x: T, y: T) -> T: ...
def func53(tag: object, x: Any, y: Any) -> Any: ...


# This should not generate an error. The earlier overload's return type is
# compatible when T@func54 (overload 2) is solved as list[T] (overload 1).
@overload
def func54[T](x: list[list[T]]) -> list[T]: ...
@overload
def func54[T](x: list[T]) -> T: ...
def func54(x: Any) -> Any: ...
