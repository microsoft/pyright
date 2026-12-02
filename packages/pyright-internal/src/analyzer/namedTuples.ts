/*
 * namedTuples.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Provides special-case logic for the construction of named tuple
 * classes with defined entry names and types.
 */

import { DiagnosticRule } from '../common/diagnosticRules';
import { convertOffsetsToRange } from '../common/positionUtils';
import { PythonVersion, pythonVersion3_13 } from '../common/pythonVersion';
import { TextRange } from '../common/textRange';
import { LocMessage } from '../localization/localize';
import { ArgCategory, ExpressionNode, ParamCategory, ParseNodeType } from '../parser/parseNodes';
import { Tokenizer } from '../parser/tokenizer';
import { AnalyzerNodeInfoAccessor } from './analyzerNodeInfo';
import { Declaration, DeclarationType, VariableDeclaration } from './declaration';
import * as ParseTreeUtils from './parseTreeUtils';
import { evaluateStaticBoolExpression } from './staticExpressions';
import { Symbol, SymbolFlags } from './symbol';
import { Arg, TypeEvaluator } from './typeEvaluatorTypes';
import {
    computeMroLinearization,
    convertToInstance,
    getTypeVarScopeId,
    isLiteralType,
    isTupleClass,
    isUnboundedTupleClass,
    specializeTupleClass,
    synthesizeTypeVarForSelfCls,
} from './typeUtils';
import {
    AnyType,
    ClassType,
    ClassTypeFlags,
    FunctionParam,
    FunctionParamFlags,
    FunctionType,
    FunctionTypeFlags,
    TupleTypeArg,
    Type,
    UnknownType,
    combineTypes,
    isClassInstance,
    isInstantiableClass,
    isKeywordOnlySeparator,
    isPositionOnlySeparator,
} from './types';

// Creates a new custom tuple factory class with named values.
// Supports both typed and untyped variants.

export function createNamedTupleType(
    evaluator: TypeEvaluator,
    errorNode: ExpressionNode,
    argList: Arg[],
    includesTypes: boolean,
    nodeInfo: AnalyzerNodeInfoAccessor,
    setSymbolResolutionPartialType: (symbol: Symbol, declaration: Declaration, type: Type) => void
): ClassType {
    const fileInfo = nodeInfo.getFileInfo(errorNode);
    let className = 'namedtuple';
    const namedTupleEntries = new Set<string>();

    // The "rename" parameter is supported only in the untyped version.
    let allowRename = false;
    if (!includesTypes) {
        const renameArg = argList.find(
            (arg) => arg.argCategory === ArgCategory.Simple && arg.name?.d.value === 'rename'
        );

        if (renameArg?.valueExpression) {
            const renameValue = evaluateStaticBoolExpression(
                renameArg.valueExpression,
                fileInfo.executionEnvironment,
                fileInfo.definedConstants
            );
            if (renameValue === true) {
                allowRename = true;
            }
        }
    }

    if (argList.length === 0) {
        evaluator.addDiagnostic(DiagnosticRule.reportCallIssue, LocMessage.namedTupleFirstArg(), errorNode);
    } else {
        const nameArg = argList[0];
        if (nameArg.argCategory !== ArgCategory.Simple) {
            evaluator.addDiagnostic(
                DiagnosticRule.reportArgumentType,
                LocMessage.namedTupleFirstArg(),
                argList[0].valueExpression || errorNode
            );
        } else if (nameArg.valueExpression && nameArg.valueExpression.nodeType === ParseNodeType.StringList) {
            className = nameArg.valueExpression.d.strings.map((s) => s.d.value).join('');
        }
    }

    // Is there is a default arg? If so, is it defined in a way that we
    // can determine its length statically?
    const defaultsArg = argList.find((arg) => arg.name?.d.value === 'defaults');
    let defaultArgCount: number | undefined = 0;
    if (defaultsArg && defaultsArg.valueExpression) {
        const defaultsArgType = evaluator.getTypeOfExpression(defaultsArg.valueExpression).type;
        if (
            isClassInstance(defaultsArgType) &&
            isTupleClass(defaultsArgType) &&
            !isUnboundedTupleClass(defaultsArgType) &&
            defaultsArgType.priv.tupleTypeArgs
        ) {
            defaultArgCount = defaultsArgType.priv.tupleTypeArgs.length;
        } else {
            defaultArgCount = undefined;
        }
    }

    const namedTupleType = evaluator.getTypingType(errorNode, 'NamedTuple') || UnknownType.create();

    const classType = ClassType.createInstantiable(
        className,
        ParseTreeUtils.getClassFullName(errorNode, fileInfo.moduleName, className),
        fileInfo.moduleName,
        fileInfo.fileUri,
        ClassTypeFlags.ValidTypeAliasClass,
        ParseTreeUtils.getTypeSourceId(errorNode),
        /* declaredMetaclass */ undefined,
        isInstantiableClass(namedTupleType) ? namedTupleType.shared.effectiveMetaclass : UnknownType.create()
    );
    classType.shared.baseClasses.push(namedTupleType);
    classType.shared.typeVarScopeId = ParseTreeUtils.getScopeIdForNode(errorNode, nodeInfo);

    // Make the generated class available while its field annotations are evaluated.
    // This allows a quoted recursive field type to resolve to the final class rather
    // than the variable currently being assigned.
    const assignmentNode = errorNode.parent;
    if (assignmentNode?.nodeType === ParseNodeType.Assignment && assignmentNode.d.rightExpr === errorNode) {
        const assignmentTarget =
            assignmentNode.d.leftExpr.nodeType === ParseNodeType.TypeAnnotation
                ? assignmentNode.d.leftExpr.d.valueExpr
                : assignmentNode.d.leftExpr;
        if (assignmentTarget.nodeType === ParseNodeType.Name) {
            evaluator.setTypeResultForNode(assignmentTarget, { type: classType });

            // If the assignment is being evaluated to resolve an earlier reference
            // to the symbol, register the class as a partial type so a recursive
            // field type does not see the symbol as an unresolved variable.
            const symbolWithScope = evaluator.lookUpSymbolRecursive(
                assignmentTarget,
                assignmentTarget.d.value,
                /* honorCodeFlow */ false
            );
            const targetDecl = symbolWithScope?.symbol.getDeclarations().find((decl) => decl.node === assignmentTarget);
            if (symbolWithScope && targetDecl) {
                setSymbolResolutionPartialType(symbolWithScope.symbol, targetDecl, classType);
            }
        }
    }

    const classFields = ClassType.getSymbolTable(classType);
    classFields.set(
        '__class__',
        Symbol.createWithType(SymbolFlags.ClassMember | SymbolFlags.IgnoredForProtocolMatch, classType)
    );

    const classTypeVar = synthesizeTypeVarForSelfCls(classType, /* isClsParam */ true);
    const constructorType = FunctionType.createSynthesizedInstance('__new__', FunctionTypeFlags.ConstructorMethod);
    constructorType.shared.declaredReturnType = convertToInstance(classTypeVar);
    constructorType.priv.constructorTypeVarScopeId = getTypeVarScopeId(classType);
    if (ParseTreeUtils.isAssignmentToDefaultsFollowingNamedTuple(errorNode)) {
        constructorType.shared.flags |= FunctionTypeFlags.DisableDefaultChecks;
    }
    constructorType.shared.typeVarScopeId = classType.shared.typeVarScopeId;
    FunctionType.addParam(
        constructorType,
        FunctionParam.create(ParamCategory.Simple, classTypeVar, FunctionParamFlags.TypeDeclared, 'cls')
    );

    const matchArgsNames: string[] = [];

    const selfParam = FunctionParam.create(
        ParamCategory.Simple,
        synthesizeTypeVarForSelfCls(classType, /* isClsParam */ false),
        FunctionParamFlags.TypeDeclared,
        'self'
    );

    let addGenericGetAttribute = false;
    const entryTypes: Type[] = [];

    if (argList.length < 2) {
        evaluator.addDiagnostic(DiagnosticRule.reportCallIssue, LocMessage.namedTupleSecondArg(), errorNode);
        addGenericGetAttribute = true;
    } else {
        const entriesArg = argList[1];
        if (entriesArg.argCategory !== ArgCategory.Simple) {
            addGenericGetAttribute = true;
        } else {
            if (
                !includesTypes &&
                entriesArg.valueExpression &&
                entriesArg.valueExpression.nodeType === ParseNodeType.StringList
            ) {
                const entryNameNode = entriesArg.valueExpression;
                const entries = entriesArg.valueExpression.d.strings
                    .map((s) => s.d.value)
                    .join('')
                    .split(/[,\s]+/)
                    .filter((entryName) => entryName.length > 0);
                const firstParamWithDefaultIndex =
                    defaultArgCount === undefined ? 0 : Math.max(0, entries.length - defaultArgCount);
                entries.forEach((entryName, index) => {
                    entryName = entryName.trim();
                    if (entryName) {
                        entryName = validateAndRenameField(
                            evaluator,
                            entryName,
                            allowRename,
                            entryNameNode,
                            index,
                            namedTupleEntries
                        );

                        const entryType = UnknownType.create();
                        const paramInfo = FunctionParam.create(
                            ParamCategory.Simple,
                            entryType,
                            FunctionParamFlags.TypeDeclared,
                            entryName,
                            index >= firstParamWithDefaultIndex ? entryType : undefined
                        );

                        FunctionType.addParam(constructorType, paramInfo);
                        const newSymbol = Symbol.createWithType(SymbolFlags.InstanceMember, entryType);
                        matchArgsNames.push(entryName);

                        // We need to associate the declaration with a parse node.
                        // In this case it's just part of a string literal value.
                        // The definition provider won't necessarily take the
                        // user to the exact spot in the string, but it's close enough.
                        const declaration: VariableDeclaration = {
                            type: DeclarationType.Variable,
                            node: entryNameNode,
                            isRuntimeTypeExpression: true,
                            uri: fileInfo.fileUri,
                            range: convertOffsetsToRange(
                                entryNameNode.start,
                                TextRange.getEnd(entryNameNode),
                                fileInfo.lines
                            ),
                            moduleName: fileInfo.moduleName,
                            isInExceptSuite: false,
                        };
                        newSymbol.addDeclaration(declaration);
                        classFields.set(entryName, newSymbol);
                        namedTupleEntries.add(entryName);
                        entryTypes.push(entryType);
                    }
                });
            } else if (
                entriesArg.valueExpression?.nodeType === ParseNodeType.List ||
                entriesArg.valueExpression?.nodeType === ParseNodeType.Tuple
            ) {
                const entryList = entriesArg.valueExpression;
                const entryExpressions =
                    entriesArg.valueExpression?.nodeType === ParseNodeType.List
                        ? entriesArg.valueExpression.d.items
                        : entriesArg.valueExpression.d.items;

                const firstParamWithDefaultIndex =
                    defaultArgCount === undefined ? 0 : Math.max(0, entryExpressions.length - defaultArgCount);

                entryExpressions.forEach((entry, index) => {
                    let entryTypeNode: ExpressionNode | undefined;
                    let entryType: Type | undefined;
                    let entryNameNode: ExpressionNode | undefined;
                    let entryName = '';

                    if (includesTypes) {
                        // Handle the variant that includes name/type tuples.
                        if (entry.nodeType === ParseNodeType.Tuple && entry.d.items.length === 2) {
                            entryNameNode = entry.d.items[0];
                            entryTypeNode = entry.d.items[1];
                            if (entryTypeNode.nodeType === ParseNodeType.Ellipsis) {
                                // A bare "..." is not a valid type expression. Report it, but
                                // keep the value type so uses of the field are still checked.
                                evaluator.addDiagnostic(
                                    DiagnosticRule.reportInvalidTypeForm,
                                    LocMessage.ellipsisContext(),
                                    entryTypeNode
                                );
                                entryType = convertToInstance(
                                    evaluator.getTypeOfExpressionExpectingType(entryTypeNode).type
                                );
                            } else if (entryTypeNode.nodeType === ParseNodeType.StringList) {
                                // A quoted field type keeps the lookup it has always had. The
                                // string-annotation path always adds ForwardRefs, whose name
                                // lookup prefers the module scope; that is right for a
                                // deferred annotation but moves a call-site name such as a
                                // nested class to a module-level one of the same name.
                                entryType = convertToInstance(
                                    evaluator.getTypeOfExpressionExpectingType(entryTypeNode).type
                                );
                            } else {
                                // The typing spec treats functional NamedTuple field types as
                                // type expressions, same as class-based annotations. Unlike a
                                // deferred annotation, a field type is evaluated at the call
                                // site, so its names must resolve in the scope where the
                                // NamedTuple call appears (a function-local class shadows a
                                // module-level one). Without runtimeTypeExpression, a
                                // postponed-annotation file adds ForwardRefs and the lookup
                                // then prefers the module scope.
                                entryType = evaluator.getTypeOfAnnotation(entryTypeNode, {
                                    runtimeTypeExpression: true,
                                });
                            }
                        } else {
                            evaluator.addDiagnostic(
                                DiagnosticRule.reportArgumentType,
                                LocMessage.namedTupleNameType(),
                                entry
                            );
                        }
                    } else {
                        entryNameNode = entry;
                        entryType = UnknownType.create();
                    }

                    if (entryNameNode) {
                        const nameTypeResult = evaluator.getTypeOfExpression(entryNameNode);
                        if (
                            isClassInstance(nameTypeResult.type) &&
                            ClassType.isBuiltIn(nameTypeResult.type, 'str') &&
                            isLiteralType(nameTypeResult.type)
                        ) {
                            entryName = nameTypeResult.type.priv.literalValue as string;

                            entryName = validateAndRenameField(
                                evaluator,
                                entryName,
                                allowRename,
                                entryNameNode,
                                index,
                                namedTupleEntries
                            );
                        } else {
                            addGenericGetAttribute = true;
                        }
                    } else {
                        addGenericGetAttribute = true;
                    }

                    if (!entryName) {
                        entryName = `_${index.toString()}`;
                    }

                    if (!entryType) {
                        entryType = UnknownType.create();
                    }

                    const paramInfo = FunctionParam.create(
                        ParamCategory.Simple,
                        entryType,
                        includesTypes ? FunctionParamFlags.TypeDeclared : FunctionParamFlags.None,
                        entryName,
                        index >= firstParamWithDefaultIndex ? entryType : undefined
                    );

                    FunctionType.addParam(constructorType, paramInfo);
                    entryTypes.push(entryType);
                    matchArgsNames.push(entryName);

                    const newSymbol = Symbol.createWithType(
                        SymbolFlags.InstanceMember | SymbolFlags.NamedTupleMember,
                        entryType
                    );
                    if (entryNameNode && entryNameNode.nodeType === ParseNodeType.StringList) {
                        const declaration: VariableDeclaration = {
                            type: DeclarationType.Variable,
                            node: entryNameNode,
                            uri: fileInfo.fileUri,
                            typeAnnotationNode: entryTypeNode,
                            range: convertOffsetsToRange(
                                entryNameNode.start,
                                TextRange.getEnd(entryNameNode),
                                fileInfo.lines
                            ),
                            moduleName: fileInfo.moduleName,
                            isInExceptSuite: false,
                        };
                        newSymbol.addDeclaration(declaration);
                    }
                    classFields.set(entryName, newSymbol);
                    namedTupleEntries.add(entryName);
                });

                // Set the type in the type cache for the dict node so it
                // doesn't get evaluated again.
                evaluator.setTypeResultForNode(entryList, { type: UnknownType.create() });
            } else {
                // A dynamic expression was used, so we can't evaluate
                // the named tuple statically.
                addGenericGetAttribute = true;
            }

            if (entriesArg.valueExpression && !addGenericGetAttribute) {
                // Set the type of the value expression node to Any so we don't attempt to
                // re-evaluate it later, potentially generating "partially unknown" errors
                // in strict mode.
                evaluator.setTypeResultForNode(entriesArg.valueExpression, { type: AnyType.create() });
            }
        }
    }

    classType.shared.namedTupleEntries = namedTupleEntries;

    if (addGenericGetAttribute) {
        constructorType.shared.parameters = [];
        FunctionType.addDefaultParams(constructorType);
        entryTypes.push(AnyType.create(/* isEllipsis */ false));
        entryTypes.push(AnyType.create(/* isEllipsis */ true));
    }

    // Always use generic parameters for __init__.
    const initType = FunctionType.createSynthesizedInstance('__init__');
    FunctionType.addParam(initType, selfParam);
    FunctionType.addDefaultParams(initType);
    initType.shared.declaredReturnType = evaluator.getNoneType();
    initType.priv.constructorTypeVarScopeId = getTypeVarScopeId(classType);

    classFields.set('__new__', Symbol.createWithType(SymbolFlags.ClassMember, constructorType));
    classFields.set('__init__', Symbol.createWithType(SymbolFlags.ClassMember, initType));

    synthesizeNamedTupleReplaceMethods(
        classFields,
        constructorType,
        selfParam,
        addGenericGetAttribute,
        fileInfo.executionEnvironment.pythonVersion
    );

    const lenType = FunctionType.createSynthesizedInstance('__len__');
    lenType.shared.declaredReturnType = evaluator.getBuiltInObject(errorNode, 'int');
    FunctionType.addParam(lenType, selfParam);
    classFields.set('__len__', Symbol.createWithType(SymbolFlags.ClassMember, lenType));

    if (addGenericGetAttribute) {
        const getAttribType = FunctionType.createSynthesizedInstance('__getattribute__');
        getAttribType.shared.declaredReturnType = AnyType.create();
        FunctionType.addParam(getAttribType, selfParam);
        FunctionType.addParam(
            getAttribType,
            FunctionParam.create(
                ParamCategory.Simple,
                evaluator.getBuiltInObject(errorNode, 'str'),
                FunctionParamFlags.TypeDeclared,
                'name'
            )
        );
        classFields.set('__getattribute__', Symbol.createWithType(SymbolFlags.ClassMember, getAttribType));
    }

    const tupleClassType = evaluator.getBuiltInType(errorNode, 'tuple');

    // Synthesize the __match_args__ class variable.
    const strType = evaluator.getBuiltInType(errorNode, 'str');
    if (
        !addGenericGetAttribute &&
        strType &&
        isInstantiableClass(strType) &&
        tupleClassType &&
        isInstantiableClass(tupleClassType)
    ) {
        const literalTypes: TupleTypeArg[] = matchArgsNames.map((name) => {
            return { type: ClassType.cloneAsInstance(ClassType.cloneWithLiteral(strType, name)), isUnbounded: false };
        });
        const matchArgsType = ClassType.cloneAsInstance(specializeTupleClass(tupleClassType, literalTypes));
        classFields.set('__match_args__', Symbol.createWithType(SymbolFlags.ClassMember, matchArgsType));
    }

    updateNamedTupleBaseClass(classType, entryTypes, !addGenericGetAttribute);

    computeMroLinearization(classType);

    return classType;
}

export function synthesizeNamedTupleReplaceMethods(
    classFields: Map<string, Symbol>,
    constructorType: FunctionType,
    selfParam: FunctionParam,
    addGenericGetAttribute: boolean,
    pythonVersion: PythonVersion
) {
    const replaceParams: FunctionParam[] = [];

    if (addGenericGetAttribute) {
        // The fields are unknown, so accept any keyword arguments. _replace
        // is keyword-only, so don't add an *args parameter.
        replaceParams.push(
            FunctionParam.create(ParamCategory.KwargsDict, AnyType.create(), FunctionParamFlags.TypeDeclared, 'kwargs')
        );
    } else {
        // Skip the receiver (the first parameter of __new__). Fields may
        // legitimately be named "self" or "cls".
        constructorType.shared.parameters.slice(1).forEach((param) => {
            if (!param.name || isPositionOnlySeparator(param) || isKeywordOnlySeparator(param)) {
                return;
            }

            replaceParams.push(
                FunctionParam.create(
                    param.category,
                    param._type,
                    param.flags,
                    param.name,
                    AnyType.create(/* isEllipsis */ true)
                )
            );
        });
    }

    const createReplaceMethod = (name: string, flags: FunctionTypeFlags) => {
        const replaceType = FunctionType.createSynthesizedInstance(name, flags);
        FunctionType.addParam(replaceType, selfParam);
        FunctionType.addKeywordOnlyParamSeparator(replaceType);
        replaceParams.forEach((param) => FunctionType.addParam(replaceType, param));
        replaceType.shared.declaredReturnType = selfParam._type;
        return replaceType;
    };

    if (PythonVersion.isGreaterOrEqualTo(pythonVersion, pythonVersion3_13)) {
        classFields.set(
            '__replace__',
            Symbol.createWithType(SymbolFlags.ClassMember, createReplaceMethod('__replace__', FunctionTypeFlags.None))
        );
    }

    // _replace is declared @final in typeshed.
    classFields.set(
        '_replace',
        Symbol.createWithType(SymbolFlags.ClassMember, createReplaceMethod('_replace', FunctionTypeFlags.Final))
    );
}

// Creates a NamedTuple _replace method with the same signature as the
// provided synthesized __replace__ method.
export function createNamedTupleReplaceFromDunderReplace(replaceType: FunctionType): FunctionType {
    const namedTupleReplaceType = FunctionType.createSynthesizedInstance('_replace', FunctionTypeFlags.Final);
    replaceType.shared.parameters.forEach((param) => FunctionType.addParam(namedTupleReplaceType, param));
    namedTupleReplaceType.shared.declaredReturnType = replaceType.shared.declaredReturnType;
    return namedTupleReplaceType;
}

export function updateNamedTupleBaseClass(classType: ClassType, typeArgs: Type[], isTypeArgExplicit: boolean): boolean {
    let isUpdateNeeded = false;

    classType.shared.baseClasses = classType.shared.baseClasses.map((baseClass) => {
        if (!isInstantiableClass(baseClass) || !ClassType.isBuiltIn(baseClass, 'NamedTuple')) {
            return baseClass;
        }

        const tupleTypeArgs: TupleTypeArg[] = [];

        if (!isTypeArgExplicit) {
            tupleTypeArgs.push({
                type: typeArgs.length > 0 ? combineTypes(typeArgs) : UnknownType.create(),
                isUnbounded: true,
            });
        } else {
            typeArgs.forEach((t) => {
                tupleTypeArgs.push({ type: t, isUnbounded: false });
            });
        }

        // Create a copy of the NamedTuple class that replaces the tuple base class.
        const clonedNamedTupleClass = ClassType.specialize(baseClass, /* typeArgs */ undefined, isTypeArgExplicit);
        clonedNamedTupleClass.shared = { ...clonedNamedTupleClass.shared };

        clonedNamedTupleClass.shared.baseClasses = clonedNamedTupleClass.shared.baseClasses.map(
            (namedTupleBaseClass) => {
                if (!isInstantiableClass(namedTupleBaseClass) || !ClassType.isBuiltIn(namedTupleBaseClass, 'tuple')) {
                    return namedTupleBaseClass;
                }

                return specializeTupleClass(namedTupleBaseClass, tupleTypeArgs, isTypeArgExplicit);
            }
        );

        computeMroLinearization(clonedNamedTupleClass);

        isUpdateNeeded = true;
        return clonedNamedTupleClass;
    });

    return isUpdateNeeded;
}

function validateAndRenameField(
    evaluator: TypeEvaluator,
    name: string,
    allowRename: boolean,
    errorNode: ExpressionNode,
    index: number,
    existingNames: ReadonlySet<string>
): string {
    const isKeyword = Tokenizer.isPythonKeyword(name);

    if (
        allowRename &&
        (!name || !Tokenizer.isPythonIdentifier(name) || name.startsWith('_') || isKeyword || existingNames.has(name))
    ) {
        return `_${index}`;
    }

    if (!name) {
        evaluator.addDiagnostic(DiagnosticRule.reportGeneralTypeIssues, LocMessage.namedTupleEmptyName(), errorNode);
        name = `_${index}`;
    } else {
        if (name.startsWith('_')) {
            evaluator.addDiagnostic(
                DiagnosticRule.reportGeneralTypeIssues,
                LocMessage.namedTupleFieldUnderscore(),
                errorNode
            );
        }
        if (isKeyword) {
            evaluator.addDiagnostic(
                DiagnosticRule.reportGeneralTypeIssues,
                LocMessage.namedTupleNameKeyword(),
                errorNode
            );
        }
    }

    if (existingNames.has(name)) {
        evaluator.addDiagnostic(DiagnosticRule.reportGeneralTypeIssues, LocMessage.namedTupleNameUnique(), errorNode);
    }

    return name;
}
