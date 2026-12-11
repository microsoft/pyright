# This sample tests that caching non-NoReturn class constructors does not
# poison classes whose hierarchy or __new__ method is partially evaluated
# or incomplete during an earlier call.

from typing import Any, Callable, NoReturn, Self, overload


# 1. Partially evaluated __new__ via default argument
def default_helper(trigger: bool = False) -> int:
    if trigger:
        PartialDefaultNew()
    return 1


class PartialDefaultNew:
    def __new__(cls, x: int = default_helper()) -> NoReturn:
        raise RuntimeError()


class PartialDefaultNewSub(PartialDefaultNew):
    pass


def test_partial_default_new(v: int | None) -> int:
    if v is None:
        PartialDefaultNew()
    reveal_type(v, expected_text="int")
    return v


def test_partial_default_new_sub(v: int | None) -> int:
    if v is None:
        PartialDefaultNewSub()
    reveal_type(v, expected_text="int")
    return v


# 2. Decorated __new__ whose decorator references the class
def make_noreturn(fn: Callable[..., Any]):
    if False:
        DecoratedNew()

    def wrapper(*args: Any, **kwargs: Any) -> NoReturn:
        raise RuntimeError()

    return wrapper


class DecoratedNew:
    @make_noreturn
    def __new__(cls) -> Self:
        return super().__new__(cls)


def test_decorated_new(v: int | None) -> int:
    if v is None:
        DecoratedNew()
    reveal_type(v, expected_text="int")
    return v


# 3. Overloaded __new__ whose NoReturn overload default arg references the class
def overload_helper(flag: bool = False) -> str:
    if flag:
        OverloadedNew(1)
    return "x"


class OverloadedNew:
    @overload
    def __new__(cls, x: int) -> Self: ...
    @overload
    def __new__(cls, x: str = overload_helper()) -> NoReturn: ...
    def __new__(cls, x: int | str = 0) -> Any:
        if isinstance(x, str):
            raise RuntimeError()
        return super().__new__(cls)


def test_overloaded_new(v: int | None) -> int:
    if v is None:
        OverloadedNew("boom")
    reveal_type(v, expected_text="int")
    return v


# 4. Incomplete __new__ assigned from a helper referencing the class
def make_new(flag: bool = False):
    if flag:
        AssignedNew()

    def _new(cls) -> NoReturn:
        raise RuntimeError()

    return _new


class AssignedNew:
    __new__ = make_new()


def test_assigned_new(v: int | None) -> int:
    if v is None:
        AssignedNew()
    reveal_type(v, expected_text="int")
    return v


# 5. Partially evaluated class hierarchy (base class expression references the class)
def get_base(flag: bool = False) -> type[object]:
    if flag:
        PartialHierarchy()
    return object


class PartialHierarchy(get_base()):
    def __new__(cls) -> NoReturn:
        raise RuntimeError()


def test_partial_hierarchy(v: int | None) -> int:
    if v is None:
        PartialHierarchy()
    reveal_type(v, expected_text="int")
    return v


# 6. Control: normal non-NoReturn class must not narrow
class NormalClass:
    pass


def test_normal_class(v: int | None) -> int:
    if v is None:
        NormalClass()
    reveal_type(v, expected_text="int | None")
    # This should generate an error
    return v
