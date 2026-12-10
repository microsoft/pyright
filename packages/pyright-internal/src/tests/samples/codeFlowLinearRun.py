from typing import Literal, Never, TypedDict, assert_type


def stop() -> Never:
    raise RuntimeError


def noop(v: int) -> int:
    return v


class Holder:
    x: int = 0


class TD(TypedDict, total=False):
    a: int
    b: str


def check_interleaved_linear_run(value: int, h: Holder) -> None:
    current: int | str = value
    deleted = value
    del deleted

    # >32 interleaved annotations, calls, member assignments, and plain assignments
    v00: int = noop(0)
    h.x = noop(0)
    v01: int = noop(1)
    h.x = noop(1)
    v02: int = noop(2)
    h.x = noop(2)
    v03: int = noop(3)
    h.x = noop(3)
    v04: int = noop(4)
    h.x = noop(4)
    v05: int = noop(5)
    h.x = noop(5)
    v06: int = noop(6)
    h.x = noop(6)
    v07: int = noop(7)
    h.x = noop(7)
    v08: int = noop(8)
    h.x = noop(8)
    v09: int = noop(9)
    h.x = noop(9)

    # First read builds the run; subsequent statements extend it in place.
    assert_type(v00, int)

    current = "latest"
    v10: int = noop(10)
    h.x = noop(10)
    v11: int = noop(11)
    h.x = noop(11)
    v12: int = noop(12)
    h.x = noop(12)
    v13: int = noop(13)
    h.x = noop(13)
    v14: int = noop(14)
    h.x = noop(14)
    v15: int = noop(15)
    h.x = noop(15)
    v16: int = noop(16)
    h.x = noop(16)
    v17: int = noop(17)
    h.x = noop(17)
    v18: int = noop(18)
    h.x = noop(18)
    v19: int = noop(19)
    h.x = noop(19)

    assert_type(current, Literal["latest"])
    assert_type(v19, int)

    # This should generate an error (unbound variable across extended linear run).
    print(deleted)


def check_noreturn_in_linear_run(value: str | None, h: Holder) -> str:
    if value is None:
        stop()
        v00: int = noop(0)
        h.x = noop(0)
        v01: int = noop(1)
        h.x = noop(1)
        v02: int = noop(2)
        h.x = noop(2)
        v03: int = noop(3)
        h.x = noop(3)
        v04: int = noop(4)
        h.x = noop(4)
        v05: int = noop(5)
        h.x = noop(5)
        v06: int = noop(6)
        h.x = noop(6)
        v07: int = noop(7)
        h.x = noop(7)
        v08: int = noop(8)
        h.x = noop(8)
        v09: int = noop(9)
        h.x = noop(9)
        _ = (v00, v01, v02, v03, v04, v05, v06, v07, v08, v09)

    return value


def check_typeddict_pop_not_skipped(d: TD, h: Holder) -> int:
    d["a"] = 1
    v00: int = noop(0)
    h.x = noop(0)
    v01: int = noop(1)
    h.x = noop(1)
    v02: int = noop(2)
    h.x = noop(2)
    v03: int = noop(3)
    h.x = noop(3)
    v04: int = noop(4)
    h.x = noop(4)
    v05: int = noop(5)
    h.x = noop(5)
    v06: int = noop(6)
    h.x = noop(6)
    v07: int = noop(7)
    h.x = noop(7)
    v08: int = noop(8)
    h.x = noop(8)
    v09: int = noop(9)
    h.x = noop(9)
    d.pop("a", None)
    v10: int = noop(10)
    h.x = noop(10)
    v11: int = noop(11)
    h.x = noop(11)
    v12: int = noop(12)
    h.x = noop(12)
    v13: int = noop(13)
    h.x = noop(13)
    v14: int = noop(14)
    h.x = noop(14)
    v15: int = noop(15)
    h.x = noop(15)
    v16: int = noop(16)
    h.x = noop(16)
    v17: int = noop(17)
    h.x = noop(17)
    v18: int = noop(18)
    h.x = noop(18)
    v19: int = noop(19)
    h.x = noop(19)
    _ = (v00, v01, v02, v03, v04, v05, v06, v07, v08, v09, v10, v11, v12, v13, v14, v15, v16, v17, v18, v19)
    # This should generate an error because d.pop("a", None) invalidated key "a".
    return d["a"]
