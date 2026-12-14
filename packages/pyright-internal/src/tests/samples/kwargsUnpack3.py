# A diagnostic based on values from an unpacked mapping should point to
# that mapping, even if other unpacked keyword arguments surround it.

from typing import TypedDict


class Prefix(TypedDict, total=False, closed=True):
    first: int
    second: str


class Suffix(TypedDict, closed=True):
    third: float


def func(first: int, second: str, third: float, extra: None = None) -> None:
    pass


def caller(prefix: Prefix, mapping: dict[str, float], suffix: Suffix) -> None:
    # Each of these calls should report an error on `mapping`.
    func(**prefix, **mapping)
    func(**prefix, **mapping, **suffix)
    func(**mapping, **prefix)
    func(1, "", **mapping)

    # The explicit value satisfies the parameter that rejected the float.
    func(**prefix, **mapping, extra=None)
