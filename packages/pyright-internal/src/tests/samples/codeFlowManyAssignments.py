from typing import Literal, Never, assert_type


def stop() -> Never:
    raise RuntimeError


def check(value: int) -> None:
    current: int | str = value
    deleted = value
    del deleted
    (
        a00, a01, a02, a03, a04, a05, a06, a07,
        a08, a09, a10, a11, a12, a13, a14, a15,
        a16, a17, a18, a19, a20, a21, a22, a23,
        a24, a25, a26, a27, a28, a29, a30, a31,
        a32, a33,
    ) = (1,) * 34
    current = "latest"
    (
        b00, b01, b02, b03, b04, b05, b06, b07,
        b08, b09, b10, b11, b12, b13, b14, b15,
        b16, b17, b18, b19, b20, b21, b22, b23,
        b24, b25, b26, b27, b28, b29, b30, b31,
        b32, b33,
    ) = (2,) * 34

    assert_type(current, Literal["latest"])
    assert_type(a00, Literal[1])
    assert_type(b33, Literal[2])

    # This should generate an error.
    print(deleted)


def check_call_boundary(value: str | None) -> str:
    if value is None:
        stop()
        (
            a00, a01, a02, a03, a04, a05, a06, a07,
            a08, a09, a10, a11, a12, a13, a14, a15,
            a16, a17, a18, a19, a20, a21, a22, a23,
            a24, a25, a26, a27, a28, a29, a30, a31,
            a32, a33,
        ) = (1,) * 34

    return value


def check_multi_write_and_segmented() -> None:
    target = 1
    (
        a00, a01, a02, a03, a04, a05, a06, a07,
        a08, a09, a10, a11, a12, a13, a14, a15,
        a16, a17, a18, a19, a20, a21, a22, a23,
        a24, a25, a26, a27, a28, a29, a30, a31,
        a32, a33,
    ) = (1,) * 34
    target = "middle"
    (
        b00, b01, b02, b03, b04, b05, b06, b07,
        b08, b09, b10, b11, b12, b13, b14, b15,
        b16, b17, b18, b19, b20, b21, b22, b23,
        b24, b25, b26, b27, b28, b29, b30, b31,
        b32, b33,
    ) = (2,) * 34
    assert_type(target, Literal["middle"])
    target = "final"
    (
        c00, c01, c02, c03, c04, c05, c06, c07,
        c08, c09, c10, c11, c12, c13, c14, c15,
        c16, c17, c18, c19, c20, c21, c22, c23,
        c24, c25, c26, c27, c28, c29, c30, c31,
        c32, c33,
    ) = (3,) * 34
    assert_type(target, Literal["final"])
    assert_type(a00, Literal[1])
    assert_type(b33, Literal[2])
    assert_type(c33, Literal[3])


def check_top_down_extension(base: Literal[42]) -> None:
    x00 = base
    x01 = base
    x02 = base
    x03 = base
    x04 = base
    x05 = base
    x06 = base
    x07 = base
    x08 = base
    x09 = base
    x10 = base
    x11 = base
    x12 = base
    x13 = base
    x14 = base
    x15 = base
    x16 = base
    x17 = base
    x18 = base
    x19 = base
    x20 = base
    x21 = base
    x22 = base
    x23 = base
    x24 = base
    x25 = base
    x26 = base
    x27 = base
    x28 = base
    x29 = base
    x30 = base
    x31 = base
    x32 = base
    x33 = base
    x34 = base
    x35 = base
    x36 = base
    x37 = base
    assert_type(x00, Literal[42])
    assert_type(x37, Literal[42])


def check_noreturn_rhs(value: str | None) -> str:
    if value is None:
        (
            a00, a01, a02, a03, a04, a05, a06, a07,
            a08, a09, a10, a11, a12, a13, a14, a15,
            a16, a17, a18, a19, a20, a21, a22, a23,
            a24, a25, a26, a27, a28, a29, a30, a31,
            a32, a33,
        ) = (1,) * 34
        _ = stop()
        (
            b00, b01, b02, b03, b04, b05, b06, b07,
            b08, b09, b10, b11, b12, b13, b14, b15,
            b16, b17, b18, b19, b20, b21, b22, b23,
            b24, b25, b26, b27, b28, b29, b30, b31,
            b32, b33,
        ) = (2,) * 34

    return value
