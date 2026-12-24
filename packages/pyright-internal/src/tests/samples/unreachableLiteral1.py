# This sample tests that strings inside an unresolved Literal subscript
# in unreachable code do not produce parse errors.

import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    if sys.platform != "linux":
        assert False

from typing import Literal

x: Literal["in-progress"] = "in-progress"
