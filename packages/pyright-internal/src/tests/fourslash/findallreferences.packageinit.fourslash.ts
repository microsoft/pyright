/// <reference path="typings/fourslash.d.ts" />

// @filename: pkg/__init__.py
//// # empty

// @filename: pkg/sub/__init__.py
//// from pkg.[|/*sub*/sub|].engine import Engine
////
//// __all__ = ["Engine"]

// @filename: pkg/sub/engine.py
//// class Engine:
////     pass

// @filename: consumer.py
//// from pkg import [|sub|]
//// [|sub|].Engine

{
    const subReferences = helper
        .getRangesByText()
        .get('sub')!
        .map((r) => {
            return { path: r.fileName, range: helper.convertPositionRange(r) };
        });

    helper.verifyFindAllReferences({
        sub: { references: subReferences },
    });
}
