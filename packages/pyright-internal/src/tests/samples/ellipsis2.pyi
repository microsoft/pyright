# This sample is a stub that refers to the "ellipsis" pseudo-type, which
# typeshed no longer defines in builtins. Older third-party stubs (such as
# NumPy < 2.2) still use it, so it is treated as "types.EllipsisType".

from typing import Any, Generic, SupportsIndex, TypeVar, overload

_T_co = TypeVar("_T_co", covariant=True)

class Array(Generic[_T_co]):
    @overload
    def __getitem__(self, key: SupportsIndex) -> Any: ...
    @overload
    def __getitem__(self, key: None | slice | ellipsis | SupportsIndex) -> Array[_T_co]: ...

def func1(x: ellipsis) -> None: ...
