# This sample tests that recursion-limit fallbacks and incomplete loop
# reachability evaluations do not poison reachabilityCache for downstream nodes.

from typing import NoReturn


def stop() -> NoReturn:
    raise RuntimeError()


def take_int(x: int) -> None:
    pass


def caller_deep(c: bool) -> None:
    res = deep_after_noreturn(c)
    reveal_type(res, expected_text="Literal[1]")
    take_int(res)


def deep_after_noreturn(c: bool):
    if c:
        return 1
    stop()
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        return "wrong"
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    if c:
        pass
    return 1


def nested_loop_return_pollution(a: bool, b: bool, c: bool):
    while a:
        while b:
            if a:
                continue
            if b:
                if c:
                    return "bogus"
                break
    return 1


r = nested_loop_return_pollution(True, True, True)
reveal_type(r, expected_text="Literal[1]")
take_int(r)
