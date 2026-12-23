# Quoted type arguments inside functional NamedTuple fields use the call-site scope.

from typing import NamedTuple, assert_type

class Item:
    def global_method(self) -> int: ...

def example() -> None:
    class Item:
        def local_method(self) -> str: ...

    Row = NamedTuple("Row", [("values", list["Item"])])
    def consume(row: Row) -> None:
        assert_type(row.values[0].local_method(), str)
        # The local Item does not define global_method.
        row.values[0].global_method()
