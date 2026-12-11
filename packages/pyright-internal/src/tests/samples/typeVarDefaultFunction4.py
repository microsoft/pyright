# This sample tests that assigning Never to a nested generic type does not
# constrain free TypeVars to Unknown, allowing TypeVar defaults to be used.

from collections.abc import Callable, Sequence
from typing import Any, Never


def func1[T = int](x: Sequence[list[T]] = ()) -> list[T]:
    return []


reveal_type(func1(), expected_text="list[int]")
reveal_type(func1([]), expected_text="list[int]")
reveal_type(func1(()), expected_text="list[int]")
reveal_type(func1([[1]]), expected_text="list[int]")


def check_controls(bottom: Sequence[Never], any_seq: Sequence[Any]) -> None:
    reveal_type(func1(bottom), expected_text="list[int]")
    reveal_type(func1(any_seq), expected_text="list[Any]")

    # This should generate an error.
    func1([1])


class Cmd[Request]: ...


class Pump[Request = Never]:
    def __init__(self, commands: Sequence[Cmd[Request]]) -> None: ...


def silent_machine() -> Sequence[Never]:
    return ()


reveal_type(Pump(silent_machine()), expected_text="Pump[Never]")


def direct[T = int](x: Sequence[T]) -> T:
    raise NotImplementedError


reveal_type(direct(silent_machine()), expected_text="Never")


def no_default[T](x: Sequence[list[T]] = ()) -> list[T]:
    return []


reveal_type(no_default(), expected_text="list[Unknown]")
reveal_type(no_default(()), expected_text="list[Unknown]")


def union_ret[T](x: Sequence[list[T]]) -> T | None:
    return None


reveal_type(union_ret(()), expected_text="None")
reveal_type(union_ret([]), expected_text="None")


def with_paramspec[**P = [int]](x: Sequence[Callable[P, None]] = ()) -> Callable[P, None]:
    raise NotImplementedError


reveal_type(with_paramspec(), expected_text="(int) -> None")
reveal_type(with_paramspec(()), expected_text="(int) -> None")


def with_tvt[*Ts = *tuple[int, str]](x: Sequence[tuple[*Ts]] = ()) -> tuple[*Ts]:
    raise NotImplementedError


reveal_type(with_tvt(), expected_text="tuple[int, str]")
reveal_type(with_tvt(()), expected_text="tuple[int, str]")


def merge[T](a: Sequence[list[T]], b: list[T]) -> list[T]:
    return b


reveal_type(merge((), [1]), expected_text="list[int]")


def contra[T = int](x: Sequence[Callable[[T], None]] = ()) -> list[T]:
    return []


reveal_type(contra(), expected_text="list[int]")
reveal_type(contra(()), expected_text="list[int]")


def inv_outer[T = int](x: list[list[T]]) -> list[T]:
    return []


def check_inv_outer(x: list[Never]) -> None:
    # This should generate an error because list is invariant.
    inv_outer(x)


def forward[**P, T](func: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    return func(*args, **kwargs)


def forward_with_default[**P = [int]](func: Callable[P, None], *args: P.args, **kwargs: P.kwargs) -> None:
    func(*args, **kwargs)


def forward_merge[**P](
    a: Sequence[Callable[P, None]],
    b: Callable[P, None],
    *args: P.args,
    **kwargs: P.kwargs,
) -> None:
    b(*args, **kwargs)


def take_int(x: int) -> None:
    pass


def check_paramspec_never(never_fn: Never, req: str) -> None:
    forward(never_fn, req)
    forward_with_default(never_fn, 1)
    # This should generate an error because P defaults to [int].
    forward_with_default(never_fn, "bad")
    forward_merge((), take_int, 1)
    # This should generate an error because P is solved to [int] from take_int.
    forward_merge((), take_int, "bad")


def check_bound_paramspec[**P](func: Callable[P, None], *args: P.args, **kwargs: P.kwargs) -> None:
    forward(func, *args, **kwargs)
    # This should generate an error because P is bound in this scope.
    forward(func, 1)


class ForwardDep[**P, **Q = P]:
    def __init__(
        self,
        source: Callable[P, None],
        callbacks: Sequence[Callable[Q, None]],
        *args: Q.args,
        **kwargs: Q.kwargs,
    ) -> None:
        for callback in callbacks:
            callback(*args, **kwargs)


def forward_chained_ps[**P = [int], **Q = P](
    a: Sequence[Callable[P, None]],
    b: Sequence[Callable[Q, None]],
    *args: Q.args,
    **kwargs: Q.kwargs,
) -> None:
    for callback in b:
        callback(*args, **kwargs)


def forward_dep_tv[T, **P = [T]](
    seed: T,
    callbacks: Sequence[Callable[P, None]],
    *args: P.args,
    **kwargs: P.kwargs,
) -> tuple[T, Callable[P, None]]:
    for callback in callbacks:
        callback(*args, **kwargs)
    raise NotImplementedError


def forward_chained_tv[T = int, **P = [T]](
    seeds: Sequence[list[T]],
    callbacks: Sequence[Callable[P, None]],
    *args: P.args,
    **kwargs: P.kwargs,
) -> tuple[list[T], Callable[P, None]]:
    for callback in callbacks:
        callback(*args, **kwargs)
    raise NotImplementedError


def check_dependent_paramspec_defaults() -> None:
    ForwardDep(take_int, (), 1)
    # This should generate an error because Q defaults to P = (x: int).
    ForwardDep(take_int, (), "bad")

    forward_chained_ps((), (), 1)
    # This should generate an error because Q defaults to P = [int].
    forward_chained_ps((), (), "bad")

    r1 = forward_dep_tv(1, (), 2)
    reveal_type(r1, expected_text="tuple[int, (int) -> None]")
    # This should generate an error because P defaults to [T] = [int].
    forward_dep_tv(1, (), "bad")

    r2 = forward_chained_tv((), (), 2)
    reveal_type(r2, expected_text="tuple[list[int], (int) -> None]")
    # This should generate an error because P defaults to [T] = [int].
    forward_chained_tv((), (), "bad")



