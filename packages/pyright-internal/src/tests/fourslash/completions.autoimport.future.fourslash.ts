/// <reference path="typings/fourslash.d.ts" />

// @filename: test.py
//// from __future__ import annot[|/*marker5*/|]
////
//// from helper_mod import [|/*import1*/|]ValueOther
////
//// def color(v: float | None) -> str:
////     if v[|/*marker1*/|] is None:
////         return ""
////     f[|/*marker2*/|]
////     all_feature[|/*marker3*/|]
////     [|ValueH/*marker4*/|]
////     return str(v)

// @filename: helper_mod.py
//// class ValueHelper:
////     pass
////
//// class ValueOther:
////     pass

{
    const import1Range = helper.getPositionRange('import1');
    const marker4Range = helper.getPositionRange('marker4');

    // @ts-ignore
    await helper.verifyCompletion('excluded', 'markdown', {
        marker1: {
            completions: [{ label: '_VersionInfo', kind: undefined }],
        },
        marker2: {
            completions: [{ label: '_Feature', kind: undefined }],
        },
        marker3: {
            completions: [{ label: 'all_feature_names', kind: undefined }],
        },
    });

    // @ts-ignore
    await helper.verifyCompletion('included', 'markdown', {
        marker4: {
            completions: [
                {
                    label: 'ValueHelper',
                    kind: Consts.CompletionItemKind.Class,
                    documentation: '```\nfrom helper_mod import ValueHelper\n```',
                    detail: 'Auto-import',
                    textEdit: { range: marker4Range, newText: 'ValueHelper' },
                    additionalTextEdits: [{ range: import1Range, newText: 'ValueHelper, ' }],
                },
            ],
        },
        marker5: {
            completions: [{ label: 'annotations', kind: Consts.CompletionItemKind.Variable }],
        },
    });
}
