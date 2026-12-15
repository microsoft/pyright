# Mapping an iterable alias must not attach it to the shared union yielded by it.
# Repeated inference previously created cycles in the alias sources (#11067).

from collections.abc import Iterator


class A[T]:
    def __iter__(self) -> Iterator[T]: ...


class B[T]:
    def __iter__(self) -> Iterator[T]: ...


type C[T] = A[T] | B[T]


def source() -> C[int | str]: ...



def generator_0():
    yield from source()


def generator_1():
    yield from source()


def generator_2():
    yield from source()


def generator_3():
    yield from source()


def generator_4():
    yield from source()


def generator_5():
    yield from source()


def generator_6():
    yield from source()


def generator_7():
    yield from source()


def generator_8():
    yield from source()


def generator_9():
    yield from source()


reveal_type(generator_0(), expected_text="Generator[int | str, Unknown, None]")
reveal_type(generator_9(), expected_text="Generator[int | str, Unknown, None]")


# Sibling mapSubtypesExpandTypeVars paths: __iter__ returning a generic union alias
# of iterators, plus calling and subscripting generic union aliases.
class IterA[T]:
    def __next__(self) -> T: ...


class IterB[T]:
    def __next__(self) -> T: ...


type IterUnion[T] = IterA[T] | IterB[T]


class IterSource[T]:
    def __iter__(self) -> IterUnion[T]: ...


def iter_source() -> IterSource[int | str]: ...


def iter_gen_0():
    yield from iter_source()


def iter_gen_1():
    yield from iter_source()


def iter_gen_2():
    yield from iter_source()


def iter_gen_3():
    yield from iter_source()


def iter_gen_4():
    yield from iter_source()


def iter_gen_5():
    yield from iter_source()


reveal_type(iter_gen_0(), expected_text="Generator[int | str, Unknown, None]")
reveal_type(iter_gen_5(), expected_text="Generator[int | str, Unknown, None]")


class CallA[T]:
    def __call__(self) -> T: ...
    def __getitem__(self, idx: int) -> T: ...


class CallB[T]:
    def __call__(self) -> T: ...
    def __getitem__(self, idx: int) -> T: ...


type CallUnion[T] = CallA[T] | CallB[T]


def call_source() -> CallUnion[int | str]: ...


def call_0():
    return call_source()()


def call_1():
    return call_source()()


def call_2():
    return call_source()()


def call_3():
    return call_source()()


def call_4():
    return call_source()()


def call_5():
    return call_source()()


def sub_0():
    return call_source()[0]


def sub_1():
    return call_source()[0]


def sub_2():
    return call_source()[0]


def sub_3():
    return call_source()[0]


def sub_4():
    return call_source()[0]


def sub_5():
    return call_source()[0]


reveal_type(call_0(), expected_text="int | str")
reveal_type(call_5(), expected_text="int | str")
reveal_type(sub_0(), expected_text="int | str")
reveal_type(sub_5(), expected_text="int | str")
