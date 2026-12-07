# This sample tests that the "ellipsis" pseudo-type used in a stub
# (ellipsis2.pyi) is treated as "types.EllipsisType".

from types import EllipsisType
from typing import assert_type

from .ellipsis2 import Array, func1


def test1(a: Array[int], key: object, e: EllipsisType):
    reveal_type(func1, expected_text="(x: EllipsisType) -> None")

    assert_type(a[...], Array[int])
    assert_type(a[e], Array[int])

    # This should generate two errors because "object" is not
    # a valid key for any overload.
    a[key]

    func1(...)
    func1(e)

    # This should generate an error because "int" is not "EllipsisType".
    func1(1)


# This should generate an error because "ellipsis" is not defined
# outside of a stub file.
def test2(x: ellipsis) -> None: ...
