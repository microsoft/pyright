# This sample tests that TypedDict key-removing calls and deletions inside
# loops, or with unpacked arguments, invalidate known key presence.

from typing import NotRequired, TypedDict


class Message(TypedDict):
    value: NotRequired[int]


class ClosedMessage(TypedDict, closed=True):
    value: NotRequired[int]


def popped_in_loop(message: Message, count: int) -> int:
    message["value"] = 1
    for _ in range(count):
        message.pop("value")
    match message:
        case {"value": _}:
            return 1
        case _:
            # This should generate an error because the loop may pop the key.
            return "missing"


def cleared_in_loop(count: int) -> int:
    message: ClosedMessage = {"value": 1}
    for _ in range(count):
        message.clear()
    match message:
        case {"value": _}:
            return 1
        case _:
            # This should generate an error because the loop may clear the key.
            return "missing"


def popped_item_in_loop(count: int) -> int:
    message: ClosedMessage = {"value": 1}
    while count:
        count -= 1
        message.popitem()
    match message:
        case {"value": _}:
            return 1
        case _:
            # This should generate an error because the loop may pop the key.
            return "missing"


def deleted_variable_key_in_loop(message: Message, keys: list[str]) -> int:
    message["value"] = 1
    for key in keys:
        del message[key]
    match message:
        case {"value": _}:
            return 1
        case _:
            # This should generate an error because the loop may delete the key.
            return "missing"


def cleared_with_unpacked_args() -> int:
    message: ClosedMessage = {"value": 1}
    message.clear(*())
    match message:
        case {"value": _}:
            return 1
        case _:
            # This should generate an error because clear removed the key.
            return "missing"


def popped_item_with_unpacked_args() -> int:
    message: ClosedMessage = {"value": 1}
    message.popitem(*())
    match message:
        case {"value": _}:
            return 1
        case _:
            # This should generate an error because popitem removed the key.
            return "missing"
