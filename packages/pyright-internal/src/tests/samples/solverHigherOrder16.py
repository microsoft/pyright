from collections.abc import Callable


def identity[T](value: str | T) -> str | T:
    return value


wide: Callable[[str | int], str | int] = identity
narrow: Callable[[str], str] = identity

# The declared return type always includes str.
invalid: Callable[[str | int], int] = identity  # error

reveal_type(identity('x'), expected_text='str')
reveal_type(narrow('x'), expected_text='str')


def bounded_identity[T: str | bytes](value: str | T) -> str | T:
    return value


bounded: Callable[[str], str] = bounded_identity


def pinned[T](value: str | T, other: T) -> str | T:
    return other


# The second parameter fixes T to int, so it cannot be specialized to str.
invalid_pinned: Callable[[str, int], str] = pinned  # error


def fixed(value: str | int) -> str | int:
    return value


# Non-generic union return types still require every member to match.
invalid_fixed: Callable[[str], str] = fixed  # error
