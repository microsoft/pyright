# This sample tests assignment of a tuple to a tuple type that contains
# an unpacked TypeVar whose upper bound is a tuple.


def test11[T1: tuple[str], U1: tuple[int], T2: tuple[str, ...]](
    t1: tuple[*T1], u1: tuple[*U1], t2: tuple[*T1, int], u2: tuple[str, *U1], t3: tuple[*T2]
):
    reveal_type(t1 + u1, expected_text="tuple[str, int]")
    reveal_type(t2 + u2, expected_text="tuple[str, int, str, int]")
    reveal_type(t3 + u1, expected_text="tuple[*tuple[str, ...], int]")
    reveal_type(t3 + (1,), expected_text="tuple[*T2@test11, Literal[1]]")
