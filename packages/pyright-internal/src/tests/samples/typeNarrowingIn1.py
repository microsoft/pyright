# This sample tests type narrowing for the "in" operator.

from typing import (
    Any,
    Callable,
    Generic,
    Literal,
    LiteralString,
    ParamSpec,
    TypeVar,
    TypedDict,
    final,
)
import random
from collections.abc import Container as AbcContainer, KeysView, Sequence


def func0(x: str | None, y: int | str):
    if random.random() < 0.5:
        x = None
        y = 1
    else:
        x = "2"
        y = "2"

    if x in ["2"]:
        reveal_type(x, expected_text="Literal['2']")

    if y in [1]:
        reveal_type(y, expected_text="Literal[1]")


def func1(x: int | str | None, y: Literal[1, 2, "b"], b: int):
    if type(x) is int or type(x) is str or x is None:
        if x in (1, 2, "a"):
            reveal_type(x, expected_text="Literal[1, 2, 'a']")

        if x in (1, "2"):
            reveal_type(x, expected_text="Literal[1, '2']")

        if x in (1, None):
            reveal_type(x, expected_text="Literal[1] | None")

        if x in (1, b, "a"):
            reveal_type(x, expected_text="int | Literal['a']")

    if y in (1, b, "a"):
        reveal_type(y, expected_text="Literal[1, 2]")

    if y in (1, "a"):
        reveal_type(y, expected_text="Literal[1]")

    if y in (1, "b"):
        reveal_type(y, expected_text="Literal[1, 'b']")


def func2(a: Literal[1, 2, 3]):
    x = (1, 2)
    if a in x:
        reveal_type(a, expected_text="Literal[1, 2]")
    else:
        reveal_type(a, expected_text="Literal[3]")


def func3(val: str | None, container: frozenset[str]):
    assert type(container) is frozenset
    if val in container:
        reveal_type(val, expected_text="str")
    else:
        reveal_type(val, expected_text="str | None")


def func4(val: str | None, container: list[str]):
    assert type(container) is list
    if val not in container:
        reveal_type(val, expected_text="str | None")
    else:
        reveal_type(val, expected_text="str")


def func5(x: str | None, y: int | None, z: dict[str, str]):
    assert type(z) is dict
    if x in z:
        reveal_type(x, expected_text="str")
    else:
        reveal_type(x, expected_text="str | None")

    if y not in z:
        reveal_type(y, expected_text="int | None")
    else:
        reveal_type(y, expected_text="Never")


def func6(x: type):
    if type(x) is type:
        if x in (str, int, float, bool):
            reveal_type(x, expected_text="type[str] | type[int] | type[float] | type[bool]")
        else:
            reveal_type(x, expected_text="type")


def func7(x: object | bytes, y: str, z: int):
    if x in (y, z):
        reveal_type(x, expected_text="object")
    else:
        reveal_type(x, expected_text="object | bytes")
    reveal_type(x, expected_text="object | bytes")


def func8(x: object):
    if x in ("a", "b", 2, None):
        reveal_type(x, expected_text="object")


def func9(x: Literal["A", "B", "C", None, True]):
    if x in (None, "B", True):
        reveal_type(x, expected_text="Literal['B', True] | None")
    else:
        reveal_type(x, expected_text="Literal['A', 'C']")
        if x not in ("A", "C"):
            reveal_type(x, expected_text="Never")
        else:
            reveal_type(x, expected_text="Literal['A', 'C']")

    if x in ("A", "B"):
        reveal_type(x, expected_text="Literal['B', 'A']")
    else:
        reveal_type(x, expected_text="Literal[True, 'C'] | None")


def func10(x: Literal["A", "B"], y: tuple[Literal["A"], ...]):
    assert type(y) is tuple
    if x in y:
        reveal_type(x, expected_text="Literal['A']")
    else:
        reveal_type(x, expected_text="Literal['A', 'B']")


class TD1(TypedDict):
    x: str


class TD2(TypedDict):
    y: str


T1 = TypeVar("T1", TD1, TD2)


def func12(v: T1):
    if "x" in v:
        # This should technically be TD1* | TD2*, but the
        # current narrowing logic implements a not-entirely-safe
        # narrowing behavior. We can fix this once PEP 728
        # is accepted.
        reveal_type(v, expected_text="TD1*")
        # reveal_type(v, expected_text="TD1* | TD2*")
    else:
        reveal_type(v, expected_text="TD2*")


P = ParamSpec("P")


class Container(Generic[P]):
    def __init__(self, func: Callable[P, str]) -> None:
        self.func = func

    def __call__(self, *args: P.args, **kwargs: P.kwargs) -> str:
        if "data" in kwargs:
            raise ValueError("data is not allowed in kwargs")

        return self.func(*args, **kwargs)


T13 = TypeVar("T13")


def func13(x: type[T13]) -> type[T13]:
    if x in (str, int, float):
        reveal_type(x, expected_text="type[str]* | type[int]* | type[float]*")

    return x


def func14(x: str, y: dict[Any, Any]):
    if x in y:
        reveal_type(x, expected_text="str")


def func15(x: Any, y: dict[str, str]):
    if x in y:
        reveal_type(x, expected_text="Any")


def func16(x: int, y: list[Literal[0, 1]]):
    assert type(y) is list
    if type(x) is int and x in y:
        reveal_type(x, expected_text="Literal[0, 1]")


def func17(x: Literal[-1, 0], y: list[Literal[0, 1]]):
    assert type(y) is list
    if x in y:
        reveal_type(x, expected_text="Literal[0]")


def func18(x: Literal[0, 1, 2], y: list[Literal[0, 1]]):
    assert type(y) is list
    if x in y:
        reveal_type(x, expected_text="Literal[0, 1]")


def func19(x: float, y: list[int]):
    assert type(y) is list
    if x in y:
        reveal_type(x, expected_text="float")


def func20(x: float, y: list[Literal[0, 1]]):
    assert type(y) is list
    if x in y:
        # Equality with an integer literal does not make a float an int.
        reveal_type(x, expected_text="float")
        x.hex()


def func21(x: int, y: list[Literal[0, True]]):
    assert type(y) is list
    if x in y:
        # An int equal to True need not be a bool.
        reveal_type(x, expected_text="int")


def func22(x: bool, y: list[Literal[0, 1]]):
    assert type(y) is list
    if x in y:
        reveal_type(x, expected_text="bool")


def func23[T: LiteralString](x: str, y: tuple[T, ...]) -> T:
    if x in y:
        # This should generate an error.
        return x
    raise ValueError(f"Invalid value {x!r}")


def func24(a: bytes | int, b: list[bytearray], c: bytearray | str, d: list[memoryview]):
    assert type(b) is list and type(d) is list
    # bytes-like types (bytes, bytearray, memoryview) are mutually comparable,
    # so container narrowing does not eliminate them against each other.
    if a in b:
        reveal_type(a, expected_text="bytes")

    if c in d:
        reveal_type(c, expected_text="bytearray")


def func25(value: Literal[b"a", b"b"]) -> Literal[b"a"]:
    if value in (b"a",):
        reveal_type(value, expected_text='Literal[b"a"]')
        return value

    reveal_type(value, expected_text='Literal[b"b"]')
    return b"a"


def func26(value: Literal[b"a", b"b"], container: list[Literal[b"a"]]):
    assert type(container) is list
    if value in container:
        reveal_type(value, expected_text='Literal[b"a"]')

    if value not in (b"a",):
        reveal_type(value, expected_text='Literal[b"b"]')
    else:
        reveal_type(value, expected_text='Literal[b"a"]')


def func27(value: Literal[b"a"] | int, a: list[bytearray], b: list[memoryview]):
    assert type(a) is list and type(b) is list
    if value in a:
        reveal_type(value, expected_text='Literal[b"a"]')

    if value in b:
        reveal_type(value, expected_text='Literal[b"a"]')


def func28(val: str | None, container: list[str] | tuple[str, ...]):
    assert type(container) is list or type(container) is tuple
    if val in container:
        reveal_type(val, expected_text="str")
    else:
        reveal_type(val, expected_text="str | None")


def func29(val: str | int | None, container: list[str] | set[int]):
    assert type(container) is list or type(container) is set
    if val in container:
        reveal_type(val, expected_text="str | int")
    else:
        reveal_type(val, expected_text="str | int | None")


def func30(k: str | int, d: dict[str, float]):
    if k in d.keys():
        reveal_type(k, expected_text="str")
    else:
        reveal_type(k, expected_text="str | int")


def func31(v: float | str, d: dict[str, float]):
    if v in d.values():
        reveal_type(v, expected_text="float")
    else:
        reveal_type(v, expected_text="float | str")


class PermissiveContainer(AbcContainer[str]):
    def __contains__(self, x: object) -> bool:
        return True


def func32(x: int | str, c: PermissiveContainer, s: Sequence[int], ks: KeysView[str]):
    if x in c:
        reveal_type(x, expected_text="int | str")
    if x in s:
        reveal_type(x, expected_text="int | str")
    if x in ks:
        reveal_type(x, expected_text="int | str")


def func33(x: bytes | int, s: Sequence[int] | list[int]):
    if x in s:
        reveal_type(x, expected_text="bytes | int")


def func34[*Ts](x: int | None, c: tuple[*Ts] | list[int]):
    assert type(c) is tuple or type(c) is list
    if x in c:
        reveal_type(x, expected_text="int | None")


def func35(x: Literal["a", "b"], y: list[Literal["a"]]):
    if x in y:
        reveal_type(x, expected_text="Literal['a', 'b']")


@final
class FinalSequence(Sequence[Literal["a"]]):
    def __getitem__(self, index: Any) -> Any: ...

    def __len__(self) -> int: ...


def func36(x: Literal["a", "b"], y: FinalSequence):
    if x in y:
        reveal_type(x, expected_text="Literal['a']")


@final
class FinalSequenceWithContains(Sequence[Literal["a"]]):
    def __getitem__(self, index: Any) -> Any: ...

    def __len__(self) -> int: ...

    def __contains__(self, value: object) -> bool: ...


def func37(x: Literal["a", "b"], y: FinalSequenceWithContains):
    if x in y:
        reveal_type(x, expected_text="Literal['a', 'b']")


class ClassA:
    def method1(self):
        return ("a",)


def func38(x: str, a: ClassA):
    assert type(x) is str
    if x in a.method1():
        reveal_type(x, expected_text="str")
