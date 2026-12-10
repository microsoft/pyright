# This sample tests that negative protocol compatibility cache entries
# distinguish class objects from instances and do not mark generic classes
# as universally incompatible when another specialization can match.

from __future__ import annotations

from dataclasses import asdict, dataclass, fields, replace
from typing import Generic, Iterable, Protocol, Self, TypeVar


@dataclass
class Item:
    x: int = 0

    @classmethod
    def cls_fields(cls):
        return fields(cls)

    def inst_fields(self):
        return fields(self)

    def inst_asdict(self):
        return asdict(self)


fields(Item)
fields(Item())
asdict(Item())
replace(Item(), x=1)


_V = TypeVar("_V", covariant=True)


class KeyStr(str):
    pass


class SupportsKeyStr(Protocol[_V]):
    def keys(self) -> Iterable[KeyStr]: ...
    def __getitem__(self, key: KeyStr, /) -> _V: ...


def takes_key_str(x: SupportsKeyStr[str]) -> None:
    pass


bad_dict: dict[str, str] = {"a": "b"}
# This should generate an error.
takes_key_str(bad_dict)

good_dict: dict[KeyStr, str] = {KeyStr("a"): "b"}
takes_key_str(good_dict)

bad_list: list[str] = ["a"]
# This should generate an error.
takes_key_str(bad_list)

also_bad_list: list[KeyStr] = [KeyStr("a")]
# This should generate an error.
takes_key_str(also_bad_list)


# Recursive protocol member annotation should not poison negative protocol cache.
class RingElement(Protocol):
    def __add__(self, other: Self | int, /) -> Self: ...


_Er = TypeVar("_Er", bound=RingElement)
_Es = TypeVar("_Es", bound=RingElement)


class Domain(Generic[_Er]):
    def convert_from(self, element: _Es, base: Domain[_Es]) -> _Er: ...


class PolyElement(Generic[_Er]):
    # This should generate an error (recursive annotation during evaluation).
    def __add__(self, other: PolyElement[_Er] | _Er | int | PolyElement[PolyElement[_Er]]) -> PolyElement[_Er]: ...


def check_ring_element(d: Domain[PolyElement[_Er]], e: PolyElement[_Er]) -> PolyElement[_Er]:
    return d.convert_from(e, d)

