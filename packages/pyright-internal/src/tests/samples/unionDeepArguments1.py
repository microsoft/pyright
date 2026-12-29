# Joining two lists must preserve distinct class arguments past the
# type comparison recursion limit, in either branch order.

from typing import assert_type


def check(text: str, number: int, flag: bool):
    a = [[[[[[[[[[[[[[[[[[[[[text]]]]]]]]]]]]]]]]]]]]]
    b = [[[[[[[[[[[[[[[[[[[[[number]]]]]]]]]]]]]]]]]]]]]
    x = (a if flag else b)[0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0]
    y = (b if not flag else a)[0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0][0]
    assert_type(x, str | int)
    assert_type(y, str | int)
    x.upper()  # This should generate an error
    if isinstance(y, str):
        y.upper()
