# Regression test for https://github.com/microsoft/pyright/issues/12179
# `with` and `async with` should accept instances of a TypeVar bound to a union
# of valid context managers.

from typing import Self


class SyncA:
    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        pass


class SyncB:
    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_: object) -> None:
        pass


class NotContextManager:
    pass


# Case A: TypeVar bounded by a union of sync context managers.
def use_sync_union[T: SyncA | SyncB](context: type[T]) -> None:
    context().__enter__()
    with context() as ctx:
        _ = ctx


# Case C: Concrete class control.
def use_sync_concrete() -> None:
    with SyncA() as ctx:
        _ = ctx


# Case D: Explicit union control.
def use_sync_explicit_union(ctx_mgr: SyncA | SyncB) -> None:
    with ctx_mgr as ctx:
        _ = ctx


# Case E: Single-class TypeVar bound.
def use_sync_single_bound[T: SyncA](context: type[T]) -> None:
    with context() as ctx:
        _ = ctx


# Case F: Optional TypeVar bound should still report optional context manager.
def use_sync_optional_bound[T: SyncA | SyncB | None](context: T) -> T:
    # This should generate an error because T may be None.
    with context as ctx:
        _ = ctx
    return context


# Case G: Union bound containing an invalid member should still report errors.
def use_sync_invalid_member[T: SyncA | NotContextManager](context: type[T]) -> None:
    # This should generate two errors (__enter__ and __exit__) for NotContextManager.
    with context() as ctx:
        _ = ctx


class AsyncA:
    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *_: object) -> None:
        pass


class AsyncB:
    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, *_: object) -> None:
        pass


# Case B: Async equivalent.
async def use_async_union[T: AsyncA | AsyncB](context: type[T]) -> None:
    async with context() as ctx:
        _ = ctx
