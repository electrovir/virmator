import {assert} from '@augment-vir/assert';
import {describe, it} from '@augment-vir/test';
import {join} from 'node:path';
import {normalizeTypedocPaths} from './typedoc-paths.js';

/** Like a mono-repo package, run from the root. Native separators, so Windows CI tests them too. */
const packageDir = join(process.cwd(), 'packages', 'a');

describe(normalizeTypedocPaths.name, () => {
    it('makes absolute paths cwd-relative with forward slashes', () => {
        /** Matches theme-vir's config, which builds its entry point with `path.resolve`. */
        assert.deepEquals(
            normalizeTypedocPaths({
                config: {
                    entryPoints: [
                        join(packageDir, 'src', 'index.ts'),
                    ],
                    out: join(packageDir, 'dist-docs'),
                },
                packageDir,
            }),
            {
                entryPoints: [
                    'packages/a/src/index.ts',
                ],
                out: 'packages/a/dist-docs',
            },
        );
    });
    it('resolves relative paths against the package rather than the cwd', () => {
        /**
         * Matches auth-vir's config: `node:path/posix` `dirname` of a Windows path collapses to
         * `.`, so its paths come out relative.
         */
        assert.deepEquals(
            normalizeTypedocPaths({
                config: {
                    entryPoints: [
                        'src/index.ts',
                        '!src/**/*.test.ts',
                    ],
                    out: 'dist-docs',
                },
                packageDir,
            }),
            {
                entryPoints: [
                    'packages/a/src/index.ts',
                    '!packages/a/src/**/*.test.ts',
                ],
                out: 'packages/a/dist-docs',
            },
        );
    });
    it('uses . for the cwd itself', () => {
        assert.deepEquals(
            normalizeTypedocPaths({
                config: {
                    out: '..',
                },
                packageDir: join(process.cwd(), 'a'),
            }),
            {
                out: '.',
            },
        );
    });
    it('leaves other options and missing paths alone', () => {
        assert.deepEquals(
            normalizeTypedocPaths({
                config: {
                    cleanOutputDir: true,
                },
                packageDir,
            }),
            {
                cleanOutputDir: true,
            },
        );
    });
});
