# This sample tests that speculative lambda evaluations preserve contextual
# parameter types when trying different callable union members.

from typing import Callable, assert_type


Callback = Callable[[int], bytes] | Callable[[str], str]

identity: Callback = lambda value: value
reveal_type(identity, expected_text="(value: str) -> str")
assert_type(identity("hello"), str)

reversed_identity: Callable[[str], str] | Callable[[int], bytes] = lambda value: value
reveal_type(reversed_identity, expected_text="(value: str) -> str")


nested: Callable[[int], Callable[[], bytes]] | Callable[[str], Callable[[], str]] = lambda value: lambda: value
assert_type(nested("hello")(), str)


class Holder:
    callback: Callback


holder = Holder()
holder.callback = lambda value: value
assert_type(holder.callback("hello"), str)

callbacks: list[Callback] = []
callbacks.append(lambda value: value)
callbacks[0] = lambda value: value

ordinary: Callable[[int], int] = lambda value: value
assert_type(ordinary(1), int)

# This should generate an error because the selected callback requires str.
identity(1)

# This should generate an error because neither callable member returns float.
invalid: Callback = lambda value: 1.0
