# This sample tests the one-parameter form of the built-in "type" call
# applied to a class object, which evaluates to the class's metaclass.


class Meta1(type):
    @property
    def prop1(self) -> int: ...


class A(metaclass=Meta1): ...


class B: ...


reveal_type(type(A), expected_text="type[Meta1]")
reveal_type(type(B), expected_text="type[type]")
reveal_type(type(A()), expected_text="type[A]")

reveal_type(A.prop1, expected_text="int")
reveal_type(type(A).prop1, expected_text="property")

reveal_type(type(A)("C", (), {}), expected_text="type[C]")


def func1(a: type[A]):
    reveal_type(type(a), expected_text="type[Meta1]")
