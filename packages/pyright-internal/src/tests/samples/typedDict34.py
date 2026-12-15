# This sample tests that narrowed forms of a generic TypedDict with the
# same type arguments are combined at control flow join points, as they
# are for a non-generic TypedDict.

from typing import NotRequired, ReadOnly, TypedDict, TypeVar, assert_type


class TD1[T](TypedDict, total=False):
    a: T
    b: T
    c: T
    d: T


def func1(val: int | None) -> TD1[int]:
    td: TD1[int] = {}
    if val is not None:
        td["a"] = val
    if val is not None:
        td["b"] = val
    if val is not None:
        td["c"] = val
    if val is not None:
        td["d"] = val

    assert_type(td, TD1[int])
    return td


def func2(val: bool) -> None:
    td: TD1[int] = {}
    if val:
        td = {"a": 1, "b": 2}
    else:
        td = {"a": 1, "c": 3}

    assert_type(td, TD1[int])


def func3(val: bool) -> None:
    td: TD1[int] | TD1[str]
    if val:
        td = TD1[int](a=1)
    else:
        td = TD1[str](a="")

    assert_type(td, TD1[int] | TD1[str])


def func4[T](val: T, cond: bool) -> TD1[T]:
    td: TD1[T] = {}
    if cond:
        td["a"] = val
    if cond:
        td["b"] = val

    assert_type(td, TD1[T])
    return td


def func5(val: bool) -> None:
    td: TD1[int] = {}
    if val:
        td["a"] = 1

    # This should generate an error because "a" may not be present.
    td["a"]

    if val:
        td["b"] = 1
    else:
        td["b"] = 2

    td["b"]


# Constrained TypeVar conditions must not be dropped when joining with an
# unconditioned narrowed copy of the same generic TypedDict.
C1 = TypeVar("C1", TD1[int], int)


def func6(x: C1) -> C1:
    other: TD1[int] = {"a": 1}
    if isinstance(x, dict):
        res = x
    else:
        res = other

    # This should generate an error because res may be an unconditioned TD1[int].
    return res


# Narrowed value types on provided entries must not be discarded when another
# branch provides a superset of keys with a different narrowed value type.
class Inner(TypedDict, total=False):
    a: int


class Outer[T](TypedDict):
    tag: T
    common: Inner
    left: NotRequired[int]


def func7(flag: bool) -> int:
    i1: Inner = {"a": 1}
    i2: Inner = {}
    rec: Outer[int]
    if flag:
        rec = {"tag": 1, "common": i1}
    else:
        rec = {"tag": 1, "common": i2, "left": 1}

    # This should generate an error because rec["common"] may lack "a".
    return rec["common"]["a"]


class SubInt(TypedDict):
    a: int


class SubNone(TypedDict):
    a: None
    b: int


class Target[T](TypedDict):
    x: T
    a: NotRequired[ReadOnly[int | None]]
    b: NotRequired[int]


def func8(flag: bool, si: SubInt, sn: SubNone) -> int:
    td: Target[int]
    if flag:
        td = {"x": 1, **si}
    else:
        td = {"x": 1, **sn}

    # This should generate an error (td["a"] is not required after fallback).
    val = td["a"]
    # This should generate an error because val may be None.
    return val + 1

