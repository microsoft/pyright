# This sample tests that specializing an overloaded bound method on a generic
# class still specializes boundToType/strippedFirstParamType on overloads whose
# own parameter and return types are concrete.

from typing import Generic, TypeVar, overload

T = TypeVar("T")
U = TypeVar("U")


class Box(Generic[T]):
    value: T

    def __init__(self, value: T) -> None:
        self.value = value

    @overload
    def m(self, x: int) -> int: ...

    @overload
    def m(self, x: str) -> T: ...

    def m(self, x: int | str) -> int | T:
        return self.value


def get_m(b: Box[U]):
    return b.m


fn_float = get_m(Box(1.5))
fn_str = get_m(Box("hello"))

reveal_type(fn_float.__self__, expected_text="Box[float]")
reveal_type(fn_str.__self__, expected_text="Box[str]")

ok: float = fn_float.__self__.value
# This should generate an error because Box[float].value cannot be assigned str.
fn_float.__self__.value = fn_str.__self__.value
