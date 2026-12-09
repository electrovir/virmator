import {assert} from '@augment-vir/assert';
import {describe, it} from '@augment-vir/test';
import {normalizeTypedocPaths} from './typedoc-paths.js';

describe(normalizeTypedocPaths.name, () => {
    it('converts absolute Windows paths to forward slashes', () => {
        /** Matches theme-vir's config, which builds its entry point with `path.resolve`. */
        assert.deepEquals(
            normalizeTypedocPaths({
                config: {
                    entryPoints: [
                        String.raw`D:\a\theme-vir\theme-vir\packages\theme-vir\src\index.ts`,
                    ],
                    out: String.raw`D:\a\theme-vir\theme-vir\packages\theme-vir\dist-docs`,
                },
                packageDir: String.raw`D:\a\theme-vir\theme-vir\packages\theme-vir`,
                isWindows: true,
            }),
            {
                entryPoints: [
                    'D:/a/theme-vir/theme-vir/packages/theme-vir/src/index.ts',
                ],
                out: 'D:/a/theme-vir/theme-vir/packages/theme-vir/dist-docs',
            },
        );
    });
    it('resolves relative Windows paths against the package rather than the cwd', () => {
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
                packageDir: String.raw`D:\a\auth-vir\auth-vir\packages\auth-vir`,
                isWindows: true,
            }),
            {
                entryPoints: [
                    'D:/a/auth-vir/auth-vir/packages/auth-vir/src/index.ts',
                    '!D:/a/auth-vir/auth-vir/packages/auth-vir/src/**/*.test.ts',
                ],
                out: 'D:/a/auth-vir/auth-vir/packages/auth-vir/dist-docs',
            },
        );
    });
    it('resolves relative POSIX paths and keeps backslash escapes', () => {
        assert.deepEquals(
            normalizeTypedocPaths({
                config: {
                    entryPoints: [
                        'src/index.ts',
                        String.raw`/repo/packages/a/src/\[id\].ts`,
                    ],
                    out: 'dist-docs',
                },
                packageDir: '/repo/packages/a',
                isWindows: false,
            }),
            {
                entryPoints: [
                    '/repo/packages/a/src/index.ts',
                    String.raw`/repo/packages/a/src/\[id\].ts`,
                ],
                out: '/repo/packages/a/dist-docs',
            },
        );
    });
    it('glob-escapes the package dir in entry points but not in out', () => {
        assert.deepEquals(
            normalizeTypedocPaths({
                config: {
                    entryPoints: [
                        'src/index.ts',
                    ],
                    out: 'dist-docs',
                },
                packageDir: '/code/app[old]',
                isWindows: false,
            }),
            {
                entryPoints: [
                    String.raw`/code/app\[old\]/src/index.ts`,
                ],
                out: '/code/app[old]/dist-docs',
            },
        );
    });
    it('leaves other options and missing paths alone', () => {
        assert.deepEquals(
            normalizeTypedocPaths({
                config: {
                    cleanOutputDir: true,
                },
                packageDir: '/repo/packages/a',
            }),
            {
                cleanOutputDir: true,
            },
        );
    });
});
