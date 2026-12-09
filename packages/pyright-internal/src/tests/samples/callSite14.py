# This sample tests call-site return type inference when an unpacked
# dictionary argument may supply parameters that have default values.

from typing import Any, Callable, ParamSpec, TypedDict, TypeVar

P = ParamSpec("P")
R = TypeVar("R")


class Traversable:
    def __truediv__(self, other: str) -> "Traversable": ...
    def read_text(self) -> str: ...


def files(module: Any) -> Any: ...


def load_descr(descr_file_name, *, descr_module="descr"):
    path = files(descr_module) / descr_file_name
    return path.read_text()


def load(data_file_name, *, descr_file_name=None, descr_module="descr", **kwargs):
    data = 1.0
    if descr_file_name is None:
        return data
    descr = load_descr(descr_file_name, descr_module=descr_module)
    return data, descr


def load_direct(data_file_name, *, descr_file_name=None, **kwargs):
    if descr_file_name is None:
        return 1.0
    return 1.0, descr_file_name


def func1(filename, kwargs):
    reveal_type(load(filename, **kwargs), expected_text="float | tuple[float, Unknown]")
    reveal_type(load_direct(filename, **kwargs), expected_text="float | tuple[float, Unknown]")


def func2(filename, kwargs: dict[str, Any]):
    reveal_type(load_direct(filename, **kwargs), expected_text="float | tuple[float, Any]")


def func3(filename):
    reveal_type(
        load_direct(filename, descr_file_name="a"),
        expected_text="float | tuple[float, Literal['a']]",
    )


def load_namespace(data, *, remove_none=True, xp=None):
    if xp is None:
        xp = 1.0
    return xp


def func4(kwargs: dict[str, bool]):
    # A mapping's value type applies to all of its keys, so it isn't used
    # for each unmatched parameter (that would make "xp" a "bool" here).
    # For a mapping with a known value type, the default value is used as
    # an approximation, even though the mapping might supply the parameter.
    skip_kwargs = dict(remove_none=False)
    reveal_type(load_namespace(1, **skip_kwargs), expected_text="float")
    reveal_type(load_namespace(1, **kwargs), expected_text="float")


def opt_int(a, x=1):
    return (a, x + 1)


def func4b(kwargs: dict[str, int], unknown_kwargs):
    # The default value is used as an approximation for a mapping with a
    # known value type.
    reveal_type(opt_int(1, **kwargs), expected_text="tuple[Literal[1], Literal[2]]")
    inferred_kwargs1 = dict(x=5)
    reveal_type(opt_int(1, **inferred_kwargs1), expected_text="tuple[Literal[1], Literal[2]]")
    inferred_kwargs2 = {"x": 5}
    reveal_type(opt_int(1, **inferred_kwargs2), expected_text="tuple[Literal[1], Literal[2]]")
    reveal_type(opt_int(1, **unknown_kwargs), expected_text="tuple[Literal[1], Unknown]")


def func5(filename, **kwargs: object):
    # Known limitation: for a mapping with a fully known value type, the
    # default value is used as an approximation, so the other branch isn't
    # considered here even though "kwargs" may supply "descr_file_name" at
    # runtime.
    reveal_type(load_direct(filename, **kwargs), expected_text="float | tuple[float, Never]")


def func5b(filename, kwargs1: dict[str, Any | None], kwargs2: dict[str, int | Any]):
    # A value type that includes Any is combined with the default value.
    reveal_type(load_direct(filename, **kwargs1), expected_text="float | tuple[float, Any]")
    reveal_type(opt_int(1, **kwargs2), expected_text="tuple[Literal[1], int | Any]")


class TD1(TypedDict):
    descr_file_name: str


class TD2(TypedDict, total=False):
    descr_file_name: str


def func7(filename, td1: TD1, td2: TD2):
    reveal_type(load_direct(filename, **td1), expected_text="float | tuple[float, str]")
    reveal_type(load_direct(filename, **td2), expected_text="float | tuple[float, str]")


def decorator(fn: Callable[P, R]) -> Callable[P, R]:
    def inner(*args: P.args, **kwargs: P.kwargs) -> R:
        reveal_type(load_direct("f", **kwargs), expected_text="float | tuple[float, Unknown]")
        return fn(*args, **kwargs)

    return inner


def annotated(data, *, count: int = 0, other=None):
    return [count], other


def func8(kwargs, int_kwargs: dict[str, int]):
    # The declared type of an annotated parameter is retained.
    reveal_type(annotated(1, **kwargs), expected_text="tuple[list[int], Unknown]")
    reveal_type(annotated(1, **int_kwargs), expected_text="tuple[list[int], None]")


def positional_only(data, flag=None, /, **kwargs):
    return flag


def func9(kwargs: dict[str, Any]):
    # A positional-only parameter can't be supplied by an unpacked dictionary.
    reveal_type(positional_only(1, **kwargs), expected_text="None")


class Indexable:
    def __getitem__(self, key):
        return key


def func10(c: Indexable, key: Any):
    # Synthesized arguments other than those from an unpacked dictionary
    # don't change the parameter types used for inference.
    reveal_type(c[key], expected_text="Unknown")


def kw_only(a, *, flag=None):
    return flag


class Box:
    def __init__(self, value: int):
        self.value = value

    def get(self, a, flag=None):
        return self.value, a, flag

    @classmethod
    def make(cls, a, flag=None):
        return cls(a), flag


def factory(**kw):
    return kw_only


def star_opt(a, flag=None):
    return flag


def decorator2(fn: Callable[P, R]) -> Callable[P, R]:
    def inner(*args: P.args, **kwargs: P.kwargs) -> R:
        reveal_type(kw_only(1, **kwargs), expected_text="Unknown")

        # The bound receiver isn't supplied by the unpacked argument.
        reveal_type(Box(1).get(1, **kwargs), expected_text="tuple[int, Literal[1], Unknown]")
        reveal_type(Box.make(1, **kwargs), expected_text="tuple[Box, Unknown | None]")

        # The decorator is applied as "kw_only(g)", so the arguments of the
        # "factory" call don't supply its parameters.
        @factory(**kwargs)
        def g() -> int:
            return 1

        reveal_type(g, expected_text="None")

        # A TypeVar unpacked dictionary is matched like other mappings.
        # Known limitation: "*xs" may supply "flag" at runtime, but the
        # default value is used for it.
        xs = [1]
        any_kwargs: dict[str, Any] = {}
        reveal_type(star_opt(*xs, **kwargs), expected_text="None")
        reveal_type(star_opt(*xs, **any_kwargs), expected_text="None")

        return fn(*args, **kwargs)

    return inner
