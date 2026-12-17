# This sample tests that subclass derivation checks remain accurate during
# class decorator evaluation when a forward-referenced subclass still has
# a pending deferred MRO completion.

from typing import Generic, TypeVar

T_co = TypeVar("T_co", covariant=True)
T_gp = TypeVar("T_gp", bound="Grandparent")


class Grandparent:
    pass


class Box(Generic[T_co]):
    pass


def deco(cls: type[Box[Grandparent]]) -> type[Box[Grandparent]]:
    return cls


@deco
class A(Grandparent, Box["B"]):
    pass


class B(A):
    pass


def generic_deco(cls: type[Box[T_gp]]) -> type[Box[T_gp]]:
    return cls


@generic_deco
class C(Grandparent, Box["D"]):
    pass


class D(C):
    pass


reveal_type(C, expected_text="type[Box[D]]")


class Unrelated:
    pass


# This should generate an error because F does not derive from Grandparent.
@deco
class E(Unrelated, Box["F"]):
    pass


class F(E):
    pass
