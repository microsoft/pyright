# This sample tests that a dataclass transform preserves an explicit
# metaclass __new__ when synthesizing __init__.

from dataclasses import dataclass
from typing import Any, Self, dataclass_transform, reveal_type


@dataclass_transform()
class BaseMeta(type):
    pass


class Meta(BaseMeta):
    def __new__(
        cls,
        name: str,
        bases: tuple[type, ...],
        namespace: dict[str, Any],
        *,
        check: bool = True,
    ) -> type:
        return super().__new__(cls, name, bases, namespace)


class Valid(metaclass=Meta, check=False):
    pass


Meta.__new__(Meta, "Valid", (), {}, check=False)


# This should generate an error because check must be a bool.
class Invalid(metaclass=Meta, check="wrong"):
    pass


# This should generate an error for the same reason.
Meta.__new__(Meta, "Invalid", (), {}, check="wrong")


reveal_type(
    Meta.__new__,
    expected_text="(cls: type[Self@Meta], name: str, bases: tuple[type, ...], "
    "namespace: dict[str, Any], *, check: bool = True) -> type",
)


@dataclass
class OrdinaryDataclass:
    value: int

    def __new__(cls, value: int) -> Self:
        return super().__new__(cls)


OrdinaryDataclass(value=1)

# This should generate a single error from the synthesized __init__.
OrdinaryDataclass(value="wrong")
