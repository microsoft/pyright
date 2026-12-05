# This sample tests static expression forms that are supported
# in the binder.

import sys
import os
import typing
from types import ModuleType

x: int

if sys.platform == "linux":
    x = 1
else:
    x = "error!"

if "linux" == sys.platform:
    x = 1
else:
    x = "error!"

if sys.version_info >= (3, 9):
    x = 1
else:
    x = "error!"

if (3, 9) <= sys.version_info:
    x = 1
else:
    x = "error!"

if sys.version_info > (3, 8):
    x = 1
else:
    x = "error!"

if sys.version_info <= (3, 8):
    x = "error!"
else:
    x = 1

if sys.version_info != (3, 8):
    x = 1
else:
    x = "error!"

if sys.version_info == (3, 8):
    x = "error!"
else:
    x = 1

if sys.version_info > (3, 8, 1):
    # This should generate an error.
    x = "error!"

if os.name == "posix":
    x = 1
else:
    x = "error!"

if "posix" == os.name:
    x = 1
else:
    x = "error!"

if sys.platform != b"linux":
    x = 1
else:
    x = "error!"

if os.name != b"posix":
    x = 1
else:
    x = "error!"

if sys.platform == f"linux":
    # This should generate an error.
    x = "error!"

if os.name == f"posix":
    # This should generate an error.
    x = "error!"

if True:
    x = 1
else:
    x = "error!"

if not False:
    x = 1
else:
    x = "error!"

DEFINED_TRUE = True
DEFINED_FALSE = False

if DEFINED_TRUE:
    x = 1
else:
    x = "error!"

if not DEFINED_FALSE:
    x = 1
else:
    x = "error!"

DEFINED_STR = "hi!"

if DEFINED_STR == "hi!":
    x = 1
else:
    x = "error!"

if "hi!" == DEFINED_STR:
    x = 1
else:
    x = "error!"


class Dummy:
    DEFINED_FALSE: bool
    DEFINED_TRUE: bool
    DEFINED_STR: str


dummy = Dummy()

if dummy.DEFINED_TRUE:
    x = 1
else:
    x = "error!"

if not dummy.DEFINED_FALSE:
    x = 1
else:
    x = "error!"

if dummy.DEFINED_STR == "hi!":
    x = 1
else:
    x = "error!"

if "hi!" == dummy.DEFINED_STR:
    x = 1
else:
    x = "error!"


class FakeSys:
    version_info = (2, 7)
    platform = "darwin"


class FakeOs:
    name = "java"


class FakeTyping:
    TYPE_CHECKING = False


def func1(sys: FakeSys) -> None:
    if sys.version_info < (3, 0):
        # This should generate an error.
        y: int = "error!"


def func2(sys: FakeSys) -> None:
    if sys.version_info[0] < 3:
        # This should generate an error.
        y: int = "error!"


def func3(sys: FakeSys) -> None:
    if sys.platform == "darwin":
        # This should generate an error.
        y: int = "error!"


def func4(os: FakeOs) -> None:
    if os.name == "java":
        # This should generate an error.
        y: int = "error!"


def func5(sys: FakeSys) -> None:
    y = sys.platform == "darwin"
    reveal_type(y, expected_text="bool")


def func6(typing: FakeTyping) -> None:
    if not typing.TYPE_CHECKING:
        # This should generate an error.
        y: int = "error!"


def func7() -> None:
    import sys

    sys: ModuleType
    reveal_type(1 if sys.version_info >= (3, 0) else "", expected_text="Literal[1]")


def func8() -> None:
    import sys

    reveal_type(1 if sys.version_info >= (3, 0) else "", expected_text="Literal[1]")
    sys = FakeSys()


def func9() -> None:
    import os as env

    env = FakeOs()
    reveal_type(1 if env.name == "java" else "", expected_text="Literal[1, '']")


def func10(flag: bool) -> None:
    import os as env

    if flag:
        env = FakeOs()
    reveal_type(1 if env.name == "java" else "", expected_text="Literal[1, '']")


def func11(flag: bool) -> None:
    import sys

    while flag:
        reveal_type(1 if sys.version_info >= (3, 0) else "", expected_text="Literal[1, '']")
        sys = FakeSys()


def func12() -> None:
    sys = FakeSys()
    import sys

    reveal_type(1 if sys.version_info >= (3, 0) else "", expected_text="Literal[1]")


def func13(flag: bool) -> None:
    sys = FakeSys()
    if flag:
        import sys

    reveal_type(1 if sys.version_info >= (3, 0) else "", expected_text="Literal[1, '']")


def func14() -> None:
    def rebind() -> None:
        nonlocal sys
        sys = FakeSys()

    import sys

    rebind()
    reveal_type(1 if sys.version_info >= (3, 0) else "", expected_text="Literal[1, '']")


def func15() -> None:
    rebind = ((sys := FakeSys()) for _ in range(1))
    import sys

    next(rebind)
    reveal_type(1 if sys.version_info >= (3, 0) else "", expected_text="Literal[1, '']")


def func16() -> None:
    import sys

    sys = FakeSys()
    import sys

    reveal_type(1 if sys.version_info >= (3, 0) else "", expected_text="Literal[1]")


def func17() -> None:
    import sys

    gen = (
        reveal_type(1 if sys.version_info >= (3, 0) else "", expected_text="Literal[1, '']")
        for _ in range(1)
    )
    sys = FakeSys()
    next(gen)


def func18() -> None:
    import os as env

    for _ in range(2):
        if env.name == "java":
            # This should generate an error.
            y: int = "error!"

        env = FakeOs()
