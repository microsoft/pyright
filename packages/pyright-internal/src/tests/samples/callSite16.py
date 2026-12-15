# This sample tests that call-site return type inference leaves TypeVars
# bound when the call is within their scope.


def func1[T](value: T) -> T:
    def inner(a):
        return a

    return inner(value)


def func2[T](value: T) -> tuple[int, T]:
    def inner(a):
        return a, value

    return inner(1)


def func3[T](value: T) -> T:
    def inner(a):
        return [a]

    # This should generate an error.
    return inner(value)


class ClassA[T]:
    def method(self, a):
        return a

    def use1(self, value: T) -> T:
        return self.method(value)

    def use2(self, value: T) -> int:
        # This should generate an error.
        return self.method(value)


# Recursive generic function with unannotated parameter must still free
# and specialize its own TypeVar.
def rec[T](x: T, out: list[T], a):
    if isinstance(a, int):
        res = rec("hello", [], "world")
        ok: str = res[0]
        # This should generate an error.
        out.append(res[0])
    return x, a


# Calling an unannotated-parameter method on a differently-specialized
# receiver of the same generic class must not conflate its T with self's T.
class Box[T]:
    def pair(self, y: T, a):
        return y, a

    def steal(self, other: "Box[str]") -> T:
        res = other.pair("oops", 1)
        # This should generate an error.
        return res[0]


# Escaping unannotated closure called outside its defining generic scope
# must free the enclosing TypeVar rather than leaking a bound TypeVar.
def outer[T](x: T, y: T):
    def inner(a):
        return (a, x, y)

    return inner


def take_list[U](xs: list[U], item: U) -> list[U]:
    return xs


f_int = outer(1, 2)
r_int = f_int("tag")
take_list([r_int[1]], 1)
