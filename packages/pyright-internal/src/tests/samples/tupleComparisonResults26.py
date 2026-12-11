# Inferred tuple elements can retain a possibly-unbound arm. The unbound
# read is reported where it occurs, so ordering compares only the bound part.
from typing import Any


def gradual(a: Any, flag: bool):
    x = a.foo
    if flag:
        g = a.bar
    return x, g  # This should generate a possibly-unbound error.


def known(flag: bool):
    if flag:
        g = 1
    return 1, g  # This should generate a possibly-unbound error.


def nested(flag: bool):
    return 1, known(flag)


def compare(a: Any) -> None:
    _ = gradual(a, True) > gradual(a, True)
    reveal_type(gradual(a, True) < (1, 2), expected_text="Any | bool")
    reveal_type(known(True) <= known(True), expected_text="bool")
    reveal_type(known(True) < (1, 2), expected_text="bool")
    reveal_type((1, 2) < known(True), expected_text="bool")
    reveal_type(nested(True) < (1, (1, 2)), expected_text="bool")

    # This should generate an operator error.
    _ = known(True) < ("x", 2)
