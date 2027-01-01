# This sample tests that a dataclass transform preserves an explicit
# metaclass __new__ when synthesizing __init__.

from typing import Any, dataclass_transform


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
