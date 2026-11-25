# This sample tests the reportIncompatibleMethodOverride
# diagnostic check.


from typing import Any, Generic, ParamSpec, Protocol, Self, TypeVar


class Base1:
    def f1(self, *, kwarg0: int) -> None: ...

    def f2(self, *, kwarg0: int) -> None: ...

    def f3(self, *, kwarg0: int) -> None: ...

    def f4(self, *, kwarg0: int) -> None: ...

    def g1(self, a: int, /, b: str, *, kwarg0: int) -> None: ...

    def g2(self, a: int, /, b: str, *, kwarg0: int) -> None: ...

    def g3(self, a: int, /, b: str, *, kwarg0: int) -> None: ...

    def g4(self, a: int, /, b: str, *, kwarg0: int) -> None: ...

    def g5(self, a: int, /, b: str, *, kwarg0: int) -> None: ...

    def g6(self, a: int, /, b: str, *, kwarg0: int) -> None: ...

    def h1(self, a: int, *args: int) -> None: ...


class Derived1(Base1):
    def f1(self, arg0: int = 0, *, kwarg0: int, kwarg1: int = 0) -> None: ...

    # This should generate an error because of a positional parameter mismatch.
    def f2(self, arg0: int, *, kwarg0: int, kwarg1: int = 0) -> None: ...

    # This should generate an error because of a missing kwarg1.
    def f3(self, arg0: int = 0, *, kwarg0: int, kwarg1: int) -> None: ...

    # This should generate an error because kwarg0 is the wrong type.
    def f4(self, arg0: int = 0, *kwarg0: str) -> None: ...

    def g1(self, xxx: int, /, b: str, *, kwarg0: int) -> None: ...

    def g2(self, __a: int, b: str, *, kwarg0: int) -> None: ...

    # This should generate an error because of a name mismatch between b and c.
    def g3(self, __a: int, c: str, *, kwarg0: int) -> None: ...

    # This should generate an error because of a type mismatch for b.
    def g4(self, __a: int, b: int, *, kwarg0: int) -> None: ...

    def g5(self, __a: int, b: str = "hi", *, kwarg0: int) -> None: ...

    def g6(self, __a: int, b: str, c: str = "hi", *, kwarg0: int) -> None: ...


P = ParamSpec("P")
R = TypeVar("R")


class Base2(Generic[P, R]):
    def method1(self, *args: P.args, **kwargs: P.kwargs) -> R: ...

    def method2(self, *args: P.args, **kwargs: P.kwargs) -> R: ...


class Derived2(Base2[P, R]):
    def method1(self, *args: P.args, **kwargs: P.kwargs) -> R: ...

    def method2(self, *args: Any, **kwargs: Any) -> R: ...


T = TypeVar("T")


class Base3:
    def method1(self, x: Self) -> Self: ...

    def method2(self, x: Self) -> Self: ...

    def method3(self, x: Self) -> Self: ...


class Derived3(Generic[T], Base3):
    # This should generate an error.
    def method1(self, x: "Derived3[T]") -> "Derived3[T]": ...

    # This should generate an error.
    def method2(self, x: "Derived3[int]") -> "Derived3[int]": ...

    # This should generate an error.
    def method3(self, x: Self) -> Self: ...


class HasValue4(Protocol):
    value: int


class Base4(Protocol):
    def method1(self: HasValue4) -> int: ...


class Derived4_1(Base4):
    value: int

    def method1(self) -> int: ...


class Derived4_2(Base4):
    def method1(self: HasValue4) -> int: ...


class Derived4_3(Base4):
    def method1(self) -> int: ...


class HasValueAndName4(HasValue4, Protocol):
    name: str


class Derived4_4(Base4):
    name: str

    def method1(self: HasValueAndName4) -> int: ...


class Base5[T]:
    def method1(self: Base5[int]) -> int: ...

    @classmethod
    def method2(cls: type[Base5[int]]) -> int: ...


class Derived5_1(Base5[int]):
    def method1(self) -> int: ...

    @classmethod
    def method2(cls) -> int: ...


class Derived5_2(Base5[str]):
    def method1(self) -> int: ...

    @classmethod
    def method2(cls) -> int: ...


class Derived5_3(Base5[int]):
    # This should generate an error.
    def method1(self: HasValue4) -> int: ...

    # This should generate an error.
    @classmethod
    def method2(cls: type[HasValue4]) -> int: ...


class Derived5_4[T](Base5[T]):
    def method1(self: Derived5_4[int]) -> int: ...

    @classmethod
    def method2(cls: type[Derived5_4[int]]) -> int: ...


class Derived5_5[T](Base5[T]):
    # This should generate an error.
    def method1(self: Derived5_5[str]) -> int: ...

    # This should generate an error.
    @classmethod
    def method2(cls: type[Derived5_5[str]]) -> int: ...


class Base6:
    def method1(self: Base6) -> int: ...

    @classmethod
    def method2(cls: type[Base6]) -> int: ...


class Derived6(Base6):
    def method1(self: object) -> int: ...

    @classmethod
    def method2(cls: type[object]) -> int: ...


class Base7:
    def method1(self: object) -> int: ...


class Derived7_1(Base7, Base6): ...


# This should generate an error because the base classes define
# method1 in an incompatible way.
class Derived7_2(Base4, Base6): ...


class Base8:
    def method1(self) -> int: ...

    def method2(self) -> Base8: ...


class Derived8_1(Base8):
    def method1(self: Self) -> int: ...


class Derived8_2(Base8):
    def method2[S: Base8](self: S) -> S: ...


class Derived8_3(Base8):
    # This should generate an error.
    def method1(self: HasValue4) -> int: ...
