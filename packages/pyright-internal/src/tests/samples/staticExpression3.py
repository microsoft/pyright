# This sample tests sys.version_info comparisons with a tuple
# that contains the release level.

import sys


def func1() -> None:
    reveal_type(
        1 if sys.version_info == (3, 13, 2, "final", 0) else "",
        expected_text="Literal[1]",
    )
    reveal_type(
        1 if sys.version_info == (3, 13, 2, "fi" "nal", 0) else "",
        expected_text="Literal[1]",
    )
    reveal_type(
        1 if sys.version_info != (3, 13, 2, r"fi" "nal", 0) else "",
        expected_text="Literal['']",
    )
    reveal_type(
        1 if sys.version_info >= (3, 13, 2, "f" "inal", 0) else "",
        expected_text="Literal[1]",
    )


def func2() -> None:
    if sys.version_info >= (3, 13, 2, "fi" "nal"):
        # This should generate an error.
        y: int = "error!"


def func3() -> None:
    reveal_type(
        1 if sys.version_info == (3, *(13, 2, "final", 0), *()) else "",
        expected_text="Literal[1]",
    )
    reveal_type(
        1 if sys.version_info == (3, 13, 2, "final", 0, *[1]) else "",
        expected_text="Literal['']",
    )


def func4(xs: tuple[int, ...]) -> None:
    reveal_type(
        1 if sys.version_info == (3, 13, 2, "final", 0, *xs) else "",
        expected_text="Literal[1, '']",
    )
    reveal_type(
        1 if sys.version_info == (3, 13, 2, "final", 0, *[x for x in xs]) else "",
        expected_text="Literal[1, '']",
    )
