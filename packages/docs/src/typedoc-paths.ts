import {posix, win32} from 'node:path';
import type * as Typedoc from 'typedoc';

/**
 * Makes a typedoc config's entry points and output path absolute, relative to the package they
 * belong to, with forward slashes. TypeDoc rejects globs that use Windows path separators, and a
 * package's own typedoc config may build either kind of path.
 *
 * @category Internal
 */
export function normalizeTypedocPaths({
    config,
    packageDir,
    isWindows = process.platform === 'win32',
}: Readonly<{
    config: Readonly<Partial<Typedoc.TypeDocOptions>>;
    /** Directory of the package being documented. Relative paths in `config` resolve against it. */
    packageDir: string;
    /** Defaults to the current platform. */
    isWindows?: boolean | undefined;
}>): Partial<Typedoc.TypeDocOptions> {
    function normalizePath(path: string, isGlob: boolean) {
        return normalizeTypedocPath({
            path,
            packageDir,
            isWindows,
            isGlob,
        });
    }

    /**
     * TypeDoc resolves relative paths against the process's cwd, which is the mono-repo root when
     * `virmator docs` runs there.
     */
    return {
        ...config,
        ...(config.entryPoints
            ? {
                  entryPoints: config.entryPoints.map((entryPoint) => {
                      return normalizePath(entryPoint, true);
                  }),
              }
            : {}),
        ...(config.out
            ? {
                  out: normalizePath(config.out, false),
              }
            : {}),
    };
}

function normalizeTypedocPath({
    path,
    packageDir,
    isWindows,
    isGlob,
}: Readonly<{
    path: string;
    packageDir: string;
    isWindows: boolean;
    /** Entry points are globs, so the package dir prefix needs glob escaping. `out` is a plain path. */
    isGlob: boolean;
}>): string {
    /** Keep TypeDoc's glob negation prefix out of path resolution. */
    const negation = path.startsWith('!') ? '!' : '';
    /** On POSIX a backslash can be a real glob escape, so only convert them on Windows. */
    function toPosix(input: string) {
        return isWindows ? input.replaceAll('\\', '/') : input;
    }
    const pathWithoutNegation = toPosix(path.slice(negation.length));

    if ((isWindows ? win32 : posix).isAbsolute(pathWithoutNegation)) {
        return negation + pathWithoutNegation;
    }

    const base = toPosix(packageDir);

    return negation + posix.join(isGlob ? escapeGlob(base) : base, pathWithoutNegation);
}

/** Same escaping TypeDoc applies to the cwd when it resolves a relative glob itself. */
function escapeGlob(path: string): string {
    return path.replaceAll(/[?*()[\]\\{}]/g, String.raw`\$&`);
}
