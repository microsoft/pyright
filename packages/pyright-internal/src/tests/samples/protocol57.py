# This sample tests that protocol compatibility caching distinguishes between
# an instantiable class (type[C]) and a class instance (C).

from typing import Protocol


class Greeter(Protocol):
    def greet(self, x: int) -> str: ...


class Introducer(Protocol):
    def introduce(self) -> Greeter: ...


class GreeterImpl:
    def greet(self, x: int) -> str:
        return ""


class IntroducerImpl:
    def introduce(self) -> GreeterImpl:
        return GreeterImpl()


def class_object(c: type[GreeterImpl]) -> None:
    # This should generate an error because type[GreeterImpl].greet is unbound.
    g: Greeter = c


def instance(i: IntroducerImpl) -> None:
    n: Introducer = i
