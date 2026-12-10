/*
 * unionExactMatch.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 */

import { EnumLiteral, isClass, isTypeSame, maxTypeRecursionCount, SentinelLiteral, Type, TypeFlags } from './types';
import { requiresSpecialization } from './typeUtils';

export interface ExactUnionMatchResult {
    readonly matched: boolean;
    readonly remainingDest: Type[];
}

export const minIndexedUnionWidth = 48;

interface MultiBucket {
    cursor: number;
    positions: number[];
}

// With default equality options, category and compatibility flags must match.
// Class names and literal values are necessary only before the top-level
// recursion cutoff. Do not encode nested arguments: recursive equality can
// approximate them.
function coarseKey(type: Type, recursionCount: number): string {
    const flags = type.flags & TypeFlags.TypeCompatibilityMask;
    if (recursionCount > maxTypeRecursionCount || !isClass(type)) {
        return `${type.category}/${flags}`;
    }

    const literalValue = type.priv.literalValue;
    if (literalValue === undefined) {
        return `${type.category}/${flags}/${type.shared.fullName}/u`;
    }
    if (literalValue instanceof EnumLiteral) {
        return `${type.category}/${flags}/${type.shared.fullName}/e:${literalValue.itemName}`;
    }
    if (literalValue instanceof SentinelLiteral) {
        return `${type.category}/${flags}/${type.shared.fullName}/s:${literalValue.classFullName}`;
    }
    return `${type.category}/${flags}/${type.shared.fullName}/${typeof literalValue}:${String(literalValue)}`;
}

function compactConsumed(source: Type[], consumed: Uint8Array) {
    let write = 0;
    for (let read = 0; read < source.length; read++) {
        if (!consumed[read]) {
            source[write++] = source[read];
        }
    }
    source.length = write;
}

// Consume the first matching source occurrence for each eligible destination.
// Preserve the caller's source array identity and the order of all residuals.
export function matchExactUnionSubtypes(
    source: Type[],
    destination: readonly Type[],
    recursionCount: number,
    useIndex: boolean
): ExactUnionMatchResult {
    const remainingDest: Type[] = [];
    let matched = false;
    const initialWidth = source.length;
    let failedChecks = 0;
    let attemptedIndex = !useIndex || initialWidth < minIndexedUnionWidth || destination.length < minIndexedUnionWidth;
    let index: Map<string, number | MultiBucket> | undefined;
    let consumed: Uint8Array | undefined;
    let visits = 0;
    const visitBudget = 8 * (initialWidth + destination.length);

    for (const dest of destination) {
        if (requiresSpecialization(dest)) {
            remainingDest.push(dest);
            continue;
        }

        if (!attemptedIndex && failedChecks >= 2 * initialWidth) {
            attemptedIndex = true;
            // Decline cheap tails or unselective indexes. This is a heuristic,
            // never a certificate of type equality or incompatibility.
            if (source.length >= minIndexedUnionWidth) {
                const sample = new Set<string>();
                const sampleCount = Math.min(source.length, 32);
                for (let i = 0; i < sampleCount; i++) {
                    sample.add(coarseKey(source[Math.floor((i * source.length) / sampleCount)], recursionCount));
                }
                if (sample.size >= 4) {
                    index = new Map();
                    consumed = new Uint8Array(source.length);
                    for (let i = 0; i < source.length; i++) {
                        const key = coarseKey(source[i], recursionCount);
                        const existing = index.get(key);
                        if (existing === undefined) {
                            index.set(key, i);
                        } else if (typeof existing === 'number') {
                            index.set(key, { cursor: 0, positions: [existing, i] });
                        } else {
                            existing.positions.push(i);
                        }
                    }
                }
            }
        }

        if (index && consumed) {
            const key = coarseKey(dest, recursionCount);
            const entry = index.get(key);
            if (entry === undefined) {
                remainingDest.push(dest);
                continue;
            }
            if (typeof entry === 'number') {
                if (++visits > visitBudget) {
                    compactConsumed(source, consumed);
                    index = undefined;
                    consumed = undefined;
                } else {
                    if (!consumed[entry] && isTypeSame(source[entry], dest, {}, recursionCount)) {
                        consumed[entry] = 1;
                        matched = true;
                    } else {
                        remainingDest.push(dest);
                    }
                    continue;
                }
            } else {
                const bucket = entry.positions;
                let start = entry.cursor;
                while (start < bucket.length && consumed[bucket[start]]) {
                    start++;
                    visits++;
                }
                entry.cursor = start;
                let found = false;
                for (let i = start; i < bucket.length; i++) {
                    if (++visits > visitBudget) {
                        // Resume the original scan for this same destination.
                        compactConsumed(source, consumed);
                        index = undefined;
                        consumed = undefined;
                        break;
                    }
                    const position = bucket[i];
                    if (!consumed[position] && isTypeSame(source[position], dest, {}, recursionCount)) {
                        consumed[position] = 1;
                        matched = found = true;
                        break;
                    }
                }
                if (index) {
                    if (!found) {
                        remainingDest.push(dest);
                    }
                    continue;
                }
            }
        }

        let position = -1;
        for (let i = 0; i < source.length; i++) {
            if (isTypeSame(source[i], dest, {}, recursionCount)) {
                position = i;
                break;
            }
        }
        if (!attemptedIndex) {
            failedChecks += position < 0 ? source.length : position;
        }
        if (position >= 0) {
            source.splice(position, 1);
            matched = true;
        } else {
            remainingDest.push(dest);
        }
    }

    if (consumed) {
        compactConsumed(source, consumed);
    }
    return { matched, remainingDest };
}
