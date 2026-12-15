# This sample tests that specializing a flattened union type alias with a
# phantom type parameter updates its typeAliasSources instead of leaking the
# unspecialized TypeVar.

from functools import partial

type Box[T] = list[T]
type Alias[T] = Box[int] | str


class C[T]:
    def union[U](self, x: Alias[T] | set[U]) -> None:
        pass


c: C[int] = C()
reveal_type(c.union, expected_text="(x: list[int] | str | set[U@union]) -> None")

# This should generate an error.
c.union(3.14)

p = partial(c.union)
p("ok")
p([1, 2])
p({1, 2})

# This should generate an error.
p(3.14)
