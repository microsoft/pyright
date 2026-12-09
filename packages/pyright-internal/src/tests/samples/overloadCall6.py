# This sample tests overload matching in cases where the match
# is ambiguous due to an Any or Unknown argument.

# pyright: reportMissingModuleSource=false

from typing import Any, Generic, Literal, Mapping, Sequence, TypeVar, overload
from typing_extensions import LiteralString, TypeIs, deprecated

_T = TypeVar("_T")


@overload
def overload1(x: int, y: float) -> float: ...


@overload
def overload1(x: str, y: float) -> str: ...


def overload1(x: str | int, y: float) -> float | str: ...


def func1(a: Any):
    v1 = overload1(1, 3.4)
    reveal_type(v1, expected_text="float")

    v2 = overload1("", 3.4)
    reveal_type(v2, expected_text="str")

    v3 = overload1(a, 3.4)
    reveal_type(v3, expected_text="Unknown")

    v4 = overload1("", a)
    reveal_type(v4, expected_text="str")


@overload
def overload2(x: int) -> Any: ...


@overload
def overload2(x: str) -> str: ...


def overload2(x: str | int) -> Any | str: ...


def func2(a: Any):
    v1 = overload2("")
    reveal_type(v1, expected_text="str")

    v2 = overload2(3)
    reveal_type(v2, expected_text="Any")

    v3 = overload2(a)
    reveal_type(v3, expected_text="Any")


@overload
def overload3(x: LiteralString) -> LiteralString: ...


@overload
def overload3(x: str) -> str: ...


def overload3(x: str) -> str: ...


def func3(a: Any, b: str):
    v1 = overload3("")
    reveal_type(v1, expected_text="LiteralString")

    v2 = overload3(b)
    reveal_type(v2, expected_text="str")

    v3 = overload3(a)
    reveal_type(v3, expected_text="str")


def func4(a: Any):
    d = dict(a)
    reveal_type(d, expected_text="dict[Any, Any]")


@overload
def overload4(x: str, *, flag: Literal[True]) -> int: ...


@overload
def overload4(x: str, *, flag: Literal[False] = ...) -> str: ...


@overload
def overload4(x: str, *, flag: bool = ...) -> int | str: ...


def overload4(x: str, *, flag: bool = False) -> int | str: ...


reveal_type(overload4("0"), expected_text="str")
reveal_type(overload4("0", flag=True), expected_text="int")
reveal_type(overload4("0", flag=False), expected_text="str")


def unknown_any() -> Any: ...


def func5(a: Any):
    reveal_type(overload4(a, flag=False), expected_text="str")
    reveal_type(overload4("0", flag=a), expected_text="Unknown")


@overload
def overload5(x: list[int]) -> list[int]: ...


@overload
def overload5(x: list[str]) -> list[str]: ...


def overload5(x: list[str] | list[int]) -> list[str] | list[int]:
    return x


def func6(y: list[Any]):
    # Known rollback limitation (#11601/#11732): first-match inference omits str materializations.
    reveal_type(overload5(y), expected_text="list[int]")


def func6_unknown(y: list):
    # Nested Unknown (missing type information) leaves the overload selection ambiguous.
    reveal_type(overload5(y), expected_text="Unknown")


@overload
def overload5_same_return(x: list[int]) -> int: ...


@overload
def overload5_same_return(x: list[str]) -> int: ...


def overload5_same_return(x: list[Any]) -> int:
    return 0


def func6_same_return(y: list[Any]):
    reveal_type(overload5_same_return(y), expected_text="int")


@overload
def overload5_covariant(x: Sequence[object]) -> int: ...


@overload
def overload5_covariant(x: list[str], y: int = 0) -> str: ...


def overload5_covariant(x: Sequence[object], y: int = 0) -> int | str:
    return 0


def func6_covariant(y: list[Any]):
    reveal_type(overload5_covariant(y), expected_text="int")


@overload
def overload5_covariant_base(x: Sequence[int]) -> int: ...


@overload
def overload5_covariant_base(x: Sequence[object]) -> object: ...


def overload5_covariant_base(x: Sequence[object]) -> object:
    return x


def func6_covariant_base(y: list[Any]):
    # Known rollback limitation (#11601): Sequence[int] does not cover every materialization.
    reveal_type(overload5_covariant_base(y), expected_text="int")


@overload
def overload5_unsupported_union(x: list[int | str]) -> int: ...


@overload
def overload5_unsupported_union(x: list[bytes | float]) -> str: ...


def overload5_unsupported_union(x: list[Any]) -> int | str:
    return 1


def func6_unsupported_union(y: list[Any]):
    reveal_type(overload5_unsupported_union(y), expected_text="int")


@overload
def overload5_mixed_any(x: int, y: Sequence[object]) -> int: ...


@overload
def overload5_mixed_any(x: str, y: Sequence[object]) -> str: ...


def overload5_mixed_any(x: int | str, y: Sequence[object]) -> int | str:
    return x


def func6_mixed_any(x: Any, y: list[Any]):
    reveal_type(overload5_mixed_any(x, y), expected_text="Unknown")


_default_list: list[Any] = []


@overload
def overload5_default(tag: Literal[1], value: list[int] = _default_list) -> Literal[1]: ...


@overload
def overload5_default(tag: int) -> int: ...


def overload5_default(tag: int, value: Any = _default_list) -> int:
    return tag


reveal_type(overload5_default(1), expected_text="Literal[1]")


@overload
def overload5_unknown(x: list[int]) -> Literal[1]: ...


@overload
def overload5_unknown(x: list[str]) -> int: ...


def overload5_unknown(x: list[Any]) -> int:
    return 1


def func6_nested_unknown(x: list):
    # Nested Unknown leaves the selection ambiguous. The results aren't equivalent,
    # so the call evaluates to Unknown rather than the wider int.
    reveal_type(overload5_unknown(x), expected_text="Unknown")


@overload
def overload5_deprecated(x: list[int]) -> int: ...


@overload
def overload5_deprecated(x: list[Any]) -> int: ...


@overload
@deprecated("fallback is deprecated")
def overload5_deprecated(x: Any) -> int: ...


def overload5_deprecated(x: Any) -> int:
    return 1


def func6_deprecated(x: list[Any]):
    reveal_type(overload5_deprecated(x), expected_text="int")


@overload
@deprecated("int overload is deprecated")
def overload5_deprecated_union(x: int) -> int: ...


@overload
def overload5_deprecated_union(x: list[int]) -> int: ...


@overload
def overload5_deprecated_union(x: list[Any]) -> int: ...


def overload5_deprecated_union(x: Any) -> int:
    return 1


def func6_deprecated_union(x: int | list[Any]):
    reveal_type(overload5_deprecated_union(x), expected_text="int")


class ClassWithOverloadedInit(Generic[_T]):
    @overload
    def __init__(self: "ClassWithOverloadedInit[int]", value: list[int]) -> None: ...

    @overload
    def __init__(self: "ClassWithOverloadedInit[str]", value: list[str]) -> None: ...

    def __init__(self, value: list[Any]) -> None:
        pass


def func6_overloaded_init(x: list[Any]):
    # Known rollback limitation (#11601/#11732): inferred self selects only the int constructor.
    reveal_type(ClassWithOverloadedInit(x), expected_text="ClassWithOverloadedInit[int]")


class ExplicitClassWithOverloadedInit(Generic[_T]):
    @overload
    def __init__(self: "ExplicitClassWithOverloadedInit[int]", value: list[int]) -> None: ...

    @overload
    def __init__(self, value: list[str]) -> None: ...

    def __init__(self, value: list[Any]) -> None:
        pass


def func6_explicit_overloaded_init(x: list[Any]):
    reveal_type(ExplicitClassWithOverloadedInit[int](x), expected_text="ExplicitClassWithOverloadedInit[int]")


@overload
def overload5_contextual(x: list[Any], flag: Literal[True]) -> str: ...


@overload
def overload5_contextual(x: list[int], flag: bool) -> object: ...


def overload5_contextual(x: list[Any], flag: bool) -> object:
    return x


reveal_type(overload5_contextual([], True), expected_text="str")


class ClassA(Generic[_T]):
    @overload
    def m1(self: "ClassA[int]") -> "ClassA[int]": ...

    @overload
    def m1(self: "ClassA[str]") -> "ClassA[str]": ...

    def m1(self) -> "ClassA[Any]":
        return self


def func7(a: ClassA[Any]):
    reveal_type(a.m1(), expected_text="OverloadResult[ClassA[int], ClassA[str]]")


class ClassB(Generic[_T]):
    @overload
    def m1(self: "ClassB[int]", obj: "int | ClassB[int]") -> "ClassB[int]": ...

    @overload
    def m1(self: "ClassB[str]", obj: "str | ClassB[str]") -> "ClassB[str]": ...

    def m1(self, obj: Any) -> "ClassB[Any]":
        return self


def func8(b: ClassB[Any]):
    # Known rollback limitation (#11601/#11732): gradual self and argument select the int branch.
    reveal_type(b.m1(b), expected_text="ClassB[int]")


_T1 = TypeVar("_T1")
_T2 = TypeVar("_T2")


@overload
def overload6(a: _T1, /) -> tuple[_T1]: ...


@overload
def overload6(a: _T1, b: _T2, /) -> tuple[_T1, _T2]: ...


@overload
def overload6(*args: _T1) -> tuple[_T1, ...]: ...


def overload6(*args: Any) -> tuple[Any, ...]:
    return tuple(args)


def func9(*args: int):
    reveal_type(overload6(*args), expected_text="tuple[int, ...]")


@overload
def overload7(a: float = ..., *, b: Literal[True] = ...) -> float: ...


@overload
def overload7(a: float = ..., *, b: bool) -> str: ...


def overload7(a: float = 1.0, *, b: bool = True) -> float | str: ...


def func10(kwargs_dict: dict[Any, Any]):
    reveal_type(overload7(**kwargs_dict), expected_text="Unknown")


def func11(kwargs_dict: dict[str, Any]):
    reveal_type(overload7(**kwargs_dict), expected_text="Unknown")


def func12(kwargs_dict: dict[str, bool]):
    reveal_type(overload7(**kwargs_dict), expected_text="str")


def func13(kwargs_dict: dict[str, Literal[True]]):
    reveal_type(overload7(**kwargs_dict), expected_text="float")


def func14():
    reveal_type(overload7(), expected_text="float")


def func15(kwargs_dict: dict[str, str]):
    # This should generate an error because str isn't a valid type for
    # the b parameter.
    overload7(1.0, **kwargs_dict)


@overload
def overload8(x: int = 3, **kwargs: int) -> int: ...


@overload
def overload8(**kwargs: str) -> str: ...


def overload8(*args, **kwargs) -> Any:
    pass


def func16(a: dict[str, Any], i: int):
    reveal_type(overload8(x=i, **a), expected_text="int")
    reveal_type(overload8(**a), expected_text="Unknown")


@overload
def overload9(x: int, y: int) -> int: ...


@overload
def overload9(x: float, y: int, z: str) -> float: ...


@overload
def overload9(x: object, y: int, z: str, a: None) -> str: ...


def overload9(x, y, z="", a=None) -> Any:
    pass


def func17(a: Any):
    reveal_type(overload9(*a), expected_text="Unknown")
    reveal_type(overload9(a, *a), expected_text="Unknown")
    reveal_type(overload9(1, *a), expected_text="Unknown")
    reveal_type(overload9(1.1, *a), expected_text="Unknown")
    reveal_type(overload9("", *a), expected_text="str")


@overload
def overload10(x: list[int]) -> list[int]: ...


@overload
def overload10(x: list[Any]) -> list[Any]: ...


def overload10(x) -> Any:
    pass


def func18(a: Any, b: list[Any], c: list[str], d: list[int]):
    reveal_type(overload10(a), expected_text="list[int]")
    # Known rollback limitation (#11601/#11732): the later covering overload is not retained.
    reveal_type(overload10(b), expected_text="list[int]")
    reveal_type(overload10(c), expected_text="list[Any]")
    reveal_type(overload10(d), expected_text="list[int]")


class ClassC:
    @overload
    def method1(self, k: Literal["hi"], default: Any) -> float: ...

    @overload
    def method1(self, k: str, default: _T) -> Any | _T: ...

    def method1(self, k: str, default: _T) -> Any | _T: ...


def func19(a: ClassC, b: list, c: Any):
    my_list1: list = []
    v1 = a.method1("hi", my_list1)
    reveal_type(v1, expected_text="float")

    v2 = a.method1("hi", b)
    reveal_type(v2, expected_text="float")

    v3 = a.method1("hi", c)
    reveal_type(v3, expected_text="float")

    my_list2: list[int] = []
    v1 = a.method1("hi", my_list2)
    reveal_type(v1, expected_text="float")


@overload
def overload11(x: str) -> TypeIs[str]: ...


@overload
def overload11(x: int) -> TypeIs[int]: ...


def overload11(x: Any) -> Any:
    return True


def func20(val: Any):
    if overload11(val):
        reveal_type(val, expected_text="Any")


def func21_nested_unknown_not_widened(x: list):
    # Widening Literal[1] | int to int here would report false positives when a
    # narrower candidate's return type is required, so the result is Unknown.
    v: Literal[1] = overload5_unknown(x)


class Base21: ...


class Derived21(Base21): ...


class Receiver21:
    @overload
    def replace(self, rule: Mapping[_T, Derived21]) -> Derived21: ...
    @overload
    def replace(self, rule: Mapping[_T, Base21]) -> Base21: ...
    def replace(self, rule: Mapping[Any, Base21]) -> Base21:
        return Base21()


def func21_nested_unknown_subclass_result(r: Receiver21, rule: dict) -> Derived21:
    # The Derived21 result must not be widened to Base21, which would
    # report a false positive here.
    return r.replace(rule)


@overload
def overload12(x: list[int]) -> int: ...


@overload
def overload12(x: Sequence[object]) -> object: ...


@overload
@deprecated("not selected for list arguments")
def overload12(x: object) -> bytes: ...


def overload12(x: object) -> object:
    return x


def func22_nested_unknown_deprecated(x: list):
    # The deprecated overload is eliminated by an earlier overload that accepts
    # every materialization, so it is not reported. The int and object results
    # aren't equivalent, so the call evaluates to Unknown.
    reveal_type(overload12(x), expected_text="Unknown")


class Mapper13(Generic[_T]):
    def __init__(self, mapping: dict[_T, str]) -> None:
        self._m = mapping

    @overload
    def conv(self, key: _T) -> str: ...
    @overload
    def conv(self, key: _T | None) -> str | None: ...
    def conv(self, key: _T | None) -> str | None:
        return self._m.get(key)  # type: ignore


def make_mapper13(raw_keys):
    return Mapper13({k: "s" for k in raw_keys})


def func23_receiver_unknown_param(raw_keys, key: Any):
    # The receiver's Unknown type argument specializes overload 1's parameter
    # to Unknown, which doesn't prove that overload 1 covers every
    # materialization. A key of None would select overload 2.
    m = make_mapper13(raw_keys)
    v = m.conv(key)
    reveal_type(v, expected_text="str | None")
    if v is None:
        # This should generate an error.
        v.upper()


class Store14(Generic[_T]):
    def __init__(self, items: list[_T]) -> None:
        self._items = items

    @overload
    def lookup(self, keys: list[_T], default: object) -> str: ...
    @overload
    def lookup(self, keys: list[int], default: None) -> str | None: ...
    def lookup(self, keys: Any, default: Any) -> Any:
        return None


def make_store14(raw):
    return Store14([x for x in raw])


def func24_receiver_nested_unknown_param(raw, keys: list[int], default: Any):
    # The receiver's Unknown type argument specializes overload 1's parameter
    # to list[Unknown], which doesn't prove coverage: a Store14[str] receiver
    # with a default of None would select overload 2.
    st = make_store14(raw)
    v = st.lookup(keys, default)
    reveal_type(v, expected_text="str | None")
    if v is None:
        # This should generate an error.
        v.upper()


class Matcher15(Generic[_T]):
    def __init__(self, v: _T) -> None:
        self._v = v

    @overload
    def choose(self, x: list[int]) -> str: ...
    @overload
    def choose(self, x: _T) -> object: ...
    def choose(self, x: Any) -> Any:
        return x


def func25_bare_receiver_unknown_param(m: Matcher15, w: list):
    # A Matcher15[list[str]] receiver would select overload 2, so overload 1
    # doesn't cover every materialization and the result is ambiguous.
    reveal_type(m.choose(w), expected_text="Unknown")

@overload
def func26_bare(x: list, d: object) -> str: ...
@overload
def func26_bare(x: list[int] | int, d: int) -> str | int: ...
def func26_bare(x: Any, d: Any) -> Any:
    return x


@overload
def func26_unannotated(x, d: int | str) -> str: ...
@overload
def func26_unannotated(x: list[int], d: int | bytes) -> str | int: ...
def func26_unannotated(x: Any, d: Any) -> Any:
    return x


class Holder16:
    @overload
    def put(self, x: list) -> str: ...
    @overload
    def put(self, x: object) -> str | int: ...
    def put(self, x: Any) -> Any:
        return x


def func26_declared_unknown_param(w: list, h: Holder16):
    # An Unknown that comes from the overload's own declaration (a bare
    # generic or an unannotated parameter) rather than from the receiver
    # covers every materialization, so the first overload is selected.
    reveal_type(func26_bare(w, 1), expected_text="str")
    reveal_type(func26_unannotated(w, 1), expected_text="str")
    reveal_type(h.put(w), expected_text="str")

class Kw17(Generic[_T]):
    def __init__(self, v: _T) -> None:
        self._v = v

    @overload
    def kw(self, d: object, **kwargs: _T) -> str: ...
    @overload
    def kw(self, d: int, **kwargs: int) -> int: ...
    def kw(self, d: Any, **kwargs: Any) -> Any:
        return d


def make_kw17(raw):
    return Kw17([x for x in raw][0])


def func27_receiver_unknown_kwargs(raw, d: Any):
    # A Kw17[str] receiver with d=1 would select overload 2, so the
    # receiver-specialized **kwargs parameter doesn't prove coverage.
    m = make_kw17(raw)
    reveal_type(m.kw(d, a=1), expected_text="Unknown")


def func28_constructor_receiver_unknown(c: type[dict], m: dict[str, int]):
    # A constructor's receiver type arguments are the result being constructed,
    # so a bare dict class keeps its outer type.
    reveal_type(c(m), expected_text="dict[Unknown, Unknown]")
    reveal_type(c({"a": 1}), expected_text="dict[Unknown, Unknown]")

    # This should generate an error.
    x = {c(m)}

def func28_narrowed(data: object):
    if isinstance(data, dict):
        reveal_type(type(data)((k, v) for k, v in data.items()), expected_text="dict[Unknown, Unknown]")