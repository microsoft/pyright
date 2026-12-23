# This sample tests reachability decided by the truthiness that a
# truthiness test established for a value.


class A:
    def __bool__(self) -> bool: ...


class B:
    def __len__(self) -> int: ...


class C:
    def __bool__(self) -> bool: ...

    def __len__(self) -> int: ...


def func1(a: A):
    if a:
        if not a:
            reveal_type(a)


def func2(a: A):
    if not a:
        if a:
            reveal_type(a)


def func3(b: B):
    if b:
        if not b:
            reveal_type(b, expected_text="B")


def func4(c: C):
    if c:
        if not c:
            reveal_type(c)


def func5(a: A):
    if a:
        pass

    if not a:
        reveal_type(a, expected_text="A")


def func6(o: object):
    if o:
        if not o:
            reveal_type(o, expected_text="object")
