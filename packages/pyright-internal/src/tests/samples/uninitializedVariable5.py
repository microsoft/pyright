# Regression cases for abstract dataclass initialization and KW_ONLY lookup.
from abc import ABC
from dataclasses import KW_ONLY, KW_ONLY as ImportedSeparator, dataclass, field
from typing import Annotated, final
from typing_extensions import assert_type


@dataclass
class Defaults(ABC):
    value: int = field(init=False, default=42)
    items: list[int] = field(init=False, default_factory=list)


@final
class InheritedDefaults(Defaults):
    pass


assert_type(InheritedDefaults().value, int)
assert_type(InheritedDefaults().items, list[int])


@final
class ReplacedDefaults(Defaults):  # error
    def __init__(self) -> None:
        pass


@dataclass
class PlainDefault(ABC):
    value: int = field(init=False, default=42)


@final
class ReplacedPlainDefault(PlainDefault):
    def __init__(self) -> None:
        pass


@dataclass
class Generated(ABC):
    value: int


@final
class InheritedInit(Generated):
    pass


@final
class ReplacedInit(Generated):  # error
    def __init__(self) -> None:
        pass


class Middle(Generated):
    def __init__(self) -> None:
        pass


@final
class ReplacedIntermediateInit(Middle):  # error
    pass


@dataclass(init=False)
class Disabled(ABC):
    value: int


@final
class DisabledInit(Disabled):  # error
    pass


@dataclass
class Real(ABC):
    _: int = field(init=False)


@dataclass
class Separator(ABC):
    _: KW_ONLY


@final
@dataclass
class RealFirst(Real, Separator):  # error
    pass


@final
@dataclass
class SeparatorFirst(Separator, Real):  # error
    pass


@final
class NonDataclassRealFirst(Real, Separator):  # error
    pass


@final
class NonDataclassSeparatorFirst(Separator, Real):  # error
    pass


assert_type(RealFirst()._, int)


Alias = KW_ONLY


@dataclass
class AliasBase(ABC):
    _: Alias
    y: int = 0


@final
@dataclass
class AliasLeaf(AliasBase):
    x: int = 1


def quoted_shadow() -> None:
    class KW_ONLY:
        pass

    @dataclass(init=False)
    class Base(ABC):
        marker: "KW_ONLY"

    @final
    class Child(Base):  # error
        pass


def renamed_shadow() -> None:
    class ImportedSeparator:
        pass

    @dataclass(init=False)
    class Base(ABC):
        marker: "ImportedSeparator"

    @final
    class Child(Base):  # error
        pass


def annotated_shadow() -> None:
    class KW_ONLY:
        pass

    @dataclass(init=False)
    class Base(ABC):
        marker: Annotated[KW_ONLY, "metadata"]

    @final
    class Child(Base):  # error
        pass


@dataclass(init=False)
class ClassLocal(ABC):
    class KW_ONLY:
        pass

    marker: "KW_ONLY"


@final
class ClassLocalLeaf(ClassLocal):  # error
    pass
