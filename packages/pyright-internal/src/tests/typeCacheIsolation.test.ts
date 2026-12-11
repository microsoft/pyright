/*
 * typeCacheIsolation.test.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 *
 * Tests for exact-node cache isolation and rollback.
 */

import * as assert from 'assert';

import { NodeIdCache, useNodeCacheIsolation } from '../analyzer/typeCacheUtils';
import { OperationCanceledException } from '../common/cancellationUtils';

test('CacheIsolationRestoresSelectedEntriesAndPreservesUnownedWrites', () => {
    const original = {};
    const replacement = {};
    const cache = new Map<number, object | undefined>([
        [1, original],
        [4, undefined],
    ]);
    const result = useNodeCacheIsolation(cache, new Set([1, 3, 4]), () => {
        assert.ok(!cache.has(1) && !cache.has(3) && !cache.has(4));
        cache.set(1, replacement);
        cache.set(2, replacement);
        cache.set(3, undefined);
        cache.set(4, replacement);
        return replacement;
    });
    assert.strictEqual(result, replacement);
    assert.strictEqual(cache.get(1), original);
    assert.strictEqual(cache.get(2), replacement);
    assert.ok(!cache.has(3) && cache.has(4));
    assert.strictEqual(cache.get(4), undefined);
});

test('CacheIsolationCommitsSelectedEntries', () => {
    const original = {};
    const unrelated = {};
    const replacement = {};
    const cache = new Map<number, object | undefined>([
        [1, original],
        [2, unrelated],
        [4, undefined],
    ]);
    const result = useNodeCacheIsolation(
        cache,
        new Set([1, 3, 4]),
        () => {
            assert.ok(!cache.has(1) && !cache.has(3) && !cache.has(4));
            assert.strictEqual(cache.get(2), unrelated);
            cache.set(1, replacement);
            cache.set(3, undefined);
            return replacement;
        },
        true
    );
    assert.strictEqual(result, replacement);
    assert.strictEqual(cache.get(1), replacement);
    assert.strictEqual(cache.get(2), unrelated);
    assert.ok(cache.has(3) && !cache.has(4));
});

test('CacheIsolationRollsBackFailures', () => {
    for (const error of [new Error('failure'), new OperationCanceledException()]) {
        const original = {};
        const unrelated = {};
        const cache = new Map<number, object | undefined>([
            [1, original],
            [2, unrelated],
            [4, undefined],
        ]);
        assert.throws(
            () =>
                useNodeCacheIsolation(
                    cache,
                    new Set([1, 3, 4]),
                    () => {
                        cache.set(1, {});
                        cache.set(3, {});
                        cache.set(4, {});
                        throw error;
                    },
                    true
                ),
            (caught) => caught === error
        );
        assert.strictEqual(cache.get(1), original);
        assert.strictEqual(cache.get(2), unrelated);
        assert.ok(!cache.has(3) && cache.has(4));
        assert.strictEqual(cache.get(4), undefined);
    }
});

test('NodeIdCacheDenseAndChunkBoundaries', () => {
    const cache = new NodeIdCache<string>();
    assert.strictEqual(cache.size, 0);
    assert.strictEqual(cache.has(0), false);
    assert.strictEqual(cache.get(0), undefined);
    assert.strictEqual(cache.delete(0), false);

    const ids = [0, 1, 1023, 1024, 2048, 4_194_303];
    for (const id of ids) {
        cache.set(id, `v${id}`);
    }
    assert.strictEqual(cache.size, ids.length);
    for (const id of ids) {
        assert.strictEqual(cache.has(id), true);
        assert.strictEqual(cache.get(id), `v${id}`);
    }

    // Overwriting an existing entry must not increment size.
    cache.set(1024, 'updated');
    assert.strictEqual(cache.size, ids.length);
    assert.strictEqual(cache.get(1024), 'updated');

    // Deleting an entry decrements size once.
    assert.strictEqual(cache.delete(1024), true);
    assert.strictEqual(cache.delete(1024), false);
    assert.strictEqual(cache.has(1024), false);
    assert.strictEqual(cache.get(1024), undefined);
    assert.strictEqual(cache.size, ids.length - 1);
});

test('NodeIdCacheOverflowAndNegativeIds', () => {
    const cache = new NodeIdCache<string>();
    const lowId = 1;
    const denseEdge = 4_194_303;
    const firstOverflow = 4_194_304;
    const highLspId = 500_000_001;
    const wrappedId = 0x1_0000_0001; // 2^32 + 1 must not collide with id 1
    const negOne = -1;
    const negChunk = -1025;

    cache
        .set(lowId, 'low')
        .set(denseEdge, 'denseEdge')
        .set(firstOverflow, 'firstOverflow')
        .set(highLspId, 'highLsp')
        .set(wrappedId, 'wrapped')
        .set(negOne, 'negOne')
        .set(negChunk, 'negChunk');

    assert.strictEqual(cache.size, 7);
    assert.strictEqual(cache.get(lowId), 'low');
    assert.strictEqual(cache.get(denseEdge), 'denseEdge');
    assert.strictEqual(cache.get(firstOverflow), 'firstOverflow');
    assert.strictEqual(cache.get(highLspId), 'highLsp');
    assert.strictEqual(cache.get(wrappedId), 'wrapped');
    assert.strictEqual(cache.get(negOne), 'negOne');
    assert.strictEqual(cache.get(negChunk), 'negChunk');

    // Overwrite and delete in overflow chunks.
    cache.set(wrappedId, 'wrapped2');
    assert.strictEqual(cache.size, 7);
    assert.strictEqual(cache.get(wrappedId), 'wrapped2');
    assert.strictEqual(cache.delete(wrappedId), true);
    assert.strictEqual(cache.delete(wrappedId), false);
    assert.strictEqual(cache.has(wrappedId), false);
    assert.strictEqual(cache.get(lowId), 'low');
    assert.strictEqual(cache.size, 6);
});

test('NodeIdCacheWorksWithNodeCacheIsolation', () => {
    const original = { name: 'original' };
    const replacement = { name: 'replacement' };
    const highOriginal = { name: 'highOriginal' };
    const cache = new NodeIdCache<{ name: string }>();
    cache.set(1, original);
    cache.set(100_000_001, highOriginal);

    useNodeCacheIsolation(cache, new Set([1, 100_000_001]), () => {
        assert.strictEqual(cache.has(1), false);
        assert.strictEqual(cache.has(100_000_001), false);
        cache.set(1, replacement);
        cache.set(2, replacement);
        cache.set(100_000_001, replacement);
    });

    assert.strictEqual(cache.get(1), original);
    assert.strictEqual(cache.get(2), replacement);
    assert.strictEqual(cache.get(100_000_001), highOriginal);
    assert.strictEqual(cache.size, 3);
});
