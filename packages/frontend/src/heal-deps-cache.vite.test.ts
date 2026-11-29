import {assert} from '@augment-vir/assert';
import {wait} from '@augment-vir/common';
import {describe, it} from '@augment-vir/test';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'vite';
import {healDepsCachePlugin} from './heal-deps-cache.vite.js';

async function withServer(
    callback: (
        params: Readonly<{
            writeMetadata: () => Promise<void>;
            deleteMetadata: () => Promise<void>;
            readRestartCount: () => number;
        }>,
    ) => Promise<void>,
) {
    const rootPath = await mkdtemp(join(tmpdir(), 'virmator-heal-deps-'));
    const depsPath = join(rootPath, 'cache', 'deps');
    const restarts: boolean[] = [];

    const server = await createServer({
        configFile: false,
        root: rootPath,
        cacheDir: join(rootPath, 'cache'),
        logLevel: 'silent',
        optimizeDeps: {
            noDiscovery: true,
        },
        plugins: [
            healDepsCachePlugin(),
        ],
    });
    /** A real restart would replace the server mid-test. */
    server.restart = (forceOptimize) => {
        restarts.push(!!forceOptimize);
        return Promise.resolve();
    };

    try {
        await callback({
            async writeMetadata() {
                await mkdir(depsPath, {
                    recursive: true,
                });
                await writeFile(join(depsPath, '_metadata.json'), '{}');
            },
            async deleteMetadata() {
                await rm(depsPath, {
                    recursive: true,
                    force: true,
                });
            },
            readRestartCount() {
                assert.isFalse(restarts.includes(false), 'Restarted without forcing optimization.');
                return restarts.length;
            },
        });
    } finally {
        await server.close();
        await rm(rootPath, {
            recursive: true,
            force: true,
        });
    }
}

describe(healDepsCachePlugin.name, () => {
    it('does not restart before the cache has ever existed', async () => {
        await withServer(async ({deleteMetadata, readRestartCount}) => {
            await deleteMetadata();
            await wait({
                milliseconds: 1500,
            });
            assert.strictEquals(readRestartCount(), 0);
        });
    });
    it('restarts once after the cache is deleted', async () => {
        await withServer(async ({writeMetadata, deleteMetadata, readRestartCount}) => {
            await writeMetadata();
            await wait({
                milliseconds: 700,
            });
            await deleteMetadata();
            await wait({
                milliseconds: 2500,
            });
            assert.strictEquals(readRestartCount(), 1);
        });
    });
});
