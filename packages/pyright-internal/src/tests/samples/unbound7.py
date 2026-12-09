# This sample tests that assignments in unreachable code still make
# a name local, matching CPython.

variable = "global"


def example_with_local():
    # This should generate an error because the later assignment makes
    # "variable" a local, so this read is unbound.
    return variable
    variable = "local"


def example_without_local():
    return variable


def outer():
    def inner():
        # This should not generate an error; the assignment below binds
        # "variable" in outer even though it is unreachable.
        nonlocal variable

    return
    variable = "local"


g_var = "global"


def example_with_unreachable_global():
    # This should not generate an error; the unreachable global directive makes
    # g_var global rather than local.
    return g_var
    global g_var
    g_var = "local"


def example_with_unreachable_nonlocal():
    n_var = "outer"

    def inner():
        # This should not generate an error; the unreachable nonlocal directive makes
        # n_var nonlocal rather than local.
        return n_var
        nonlocal n_var
        n_var = "local"


lambda_body_var = "global"


def example_with_unreachable_lambda_body():
    # This should not generate an error; the assignment expression belongs to the
    # lambda's scope rather than the enclosing function.
    return lambda_body_var
    _ = lambda: (lambda_body_var := "lambda")


lambda_default_var = "global"


def example_with_unreachable_lambda_default():
    # This should generate an error because the default value is evaluated in the
    # enclosing scope, making lambda_default_var a local.
    return lambda_default_var
    _ = lambda a=(lambda_default_var := "default"): a


func_default_var = "global"


def example_with_unreachable_func_default():
    # This should generate an error because parameter defaults are evaluated in the
    # enclosing scope, making func_default_var a local.
    return func_default_var

    def nested_func(a=(func_default_var := "default")):
        pass


func_decorator_var = "global"


def example_with_unreachable_func_decorator():
    # This should generate an error because decorators are evaluated in the enclosing
    # scope, making func_decorator_var a local.
    return func_decorator_var

    @(func_decorator_var := (lambda fn: fn))
    def nested_func():
        pass


class_base_var = "global"


def example_with_unreachable_class_base():
    # This should generate an error because class bases are evaluated in the enclosing
    # scope, making class_base_var a local.
    return class_base_var

    class NestedClass((class_base_var := object)):
        pass


class_decorator_var = "global"


def example_with_unreachable_class_decorator():
    # This should generate an error because class decorators are evaluated in the
    # enclosing scope, making class_decorator_var a local.
    return class_decorator_var

    @(class_decorator_var := (lambda cls: cls))
    class NestedClass:
        pass


_ = "global"


def example_with_unreachable_wildcard_pattern():
    # This should not generate an error; a wildcard pattern does not bind a name.
    return _
    match 0:
        case _:
            pass


mapping_rest_var = "global"


def example_with_unreachable_mapping_rest_capture():
    # This should generate an error because the mapping rest capture makes
    # mapping_rest_var a local.
    return mapping_rest_var
    match {}:
        case {**mapping_rest_var}:
            pass


class ClassWithUnreachableAssignment:
    if False:
        dead_attr = 1

    def __getattr__(self, name: str) -> int:
        return 1


# This should not be Unbound; dead class-body assignments do not create
# attributes, so __getattr__ is used.
reveal_type(ClassWithUnreachableAssignment().dead_attr, expected_text="int")


import sys
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    import datetime as config_dependency


def example_with_not_type_checking_import():
    # This should not generate an error; the branch is unreachable only
    # because TYPE_CHECKING is assumed true, and it runs at runtime, so its
    # binding does not make the name always unbound.
    if not TYPE_CHECKING:
        import datetime as config_dependency
    return config_dependency.datetime(2020, 1, 1)


def example_with_version_check():
    # This should generate an error; the branch is unreachable for the
    # configured Python version, and the assignment still makes
    # "variable" local, so reading it raises UnboundLocalError.
    if sys.version_info < (3, 0):
        variable = "local"
    return variable


def example_with_literal_condition():
    # This should generate an error; "if False" is unreachable in every
    # configuration, so the assignment makes "variable" an unbound local.
    if False:
        variable = "local"
    return variable


def example_with_literal_and_type_checking():
    # This should generate an error; the condition is false whether or
    # not TYPE_CHECKING is true.
    if False and TYPE_CHECKING:
        variable = "local"
    return variable


global_in_runtime_branch = 1


def example_with_global_in_runtime_branch():
    # The global directive applies to the whole function even though the
    # branch is skipped during analysis.
    if not TYPE_CHECKING:
        global global_in_runtime_branch
    reveal_type(global_in_runtime_branch, expected_text="int")
    global_in_runtime_branch = 2


def example_with_nonlocal_in_runtime_branch():
    outer_value = 1

    def inner():
        if not TYPE_CHECKING:
            nonlocal outer_value
        reveal_type(outer_value, expected_text="int")
        outer_value = 2

    return inner


runtime_only_value = "outer"


def example_with_read_before_runtime_only_assignment():
    # Known tradeoff, matching Pyright 1.1.413: this should not generate an
    # error, although CPython raises UnboundLocalError here. Assignments in
    # branches skipped only because TYPE_CHECKING is assumed true do not
    # create local bindings, so the read resolves to the module variable.
    result = runtime_only_value
    reveal_type(result, expected_text="str")
    if not TYPE_CHECKING:
        runtime_only_value = "local"
    return result
