import {assert} from '@augment-vir/assert';
import {describe, it, snapshotCases} from '@augment-vir/test';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createOutputText, createSnapshotOutputPath, SnapshotStore} from './snapshot-store.js';

describe(createOutputText.name, () => {
    snapshotCases(createOutputText, [
        {
            it: 'handles string values',
            input: {
                'thing > test': 'hello there',
                'thing > test 2': 'hello there 2',
            },
        },
        {
            it: 'handles object values',
            input: {
                'thing > test': {
                    nested: {
                        object: true,
                    },
                },
            },
        },
    ]);
});

describe(SnapshotStore.name, () => {
    it('loads an existing snapshot file from a path that is not a valid URL as-is', async () => {
        /** `#` breaks a raw-path `import()` on every OS, just as drive letters do on Windows. */
        const tempDirPath = await mkdtemp(join(tmpdir(), 'snapshot-store #'));
        const testFilePath = join(tempDirPath, 'example.test.ts');
        const snapshotStore = new SnapshotStore();

        try {
            await writeFile(
                createSnapshotOutputPath(testFilePath),
                createOutputText({
                    'existing snapshot': 'saved value',
                }),
            );

            assert.strictEquals(
                await snapshotStore.getSnapshot(testFilePath, {
                    name: 'existing snapshot',
                }),
                'saved value',
            );
        } finally {
            snapshotStore.destroy();
            await rm(tempDirPath, {
                recursive: true,
                force: true,
            });
        }
    });
});
