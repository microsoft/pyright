# This sample tests static conditions that refer to a module rebound by
# a wildcard import.

import sys

from .staticExpression6 import *

if sys.platform == "win32":
    a: int = ""

from .staticExpression7 import *

if sys.platform == "win32":
    # This should generate an error.
    b: int = ""
