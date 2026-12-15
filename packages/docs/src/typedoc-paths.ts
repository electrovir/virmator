import {isOperatingSystem, OperatingSystem, toPosixPath} from '@augment-vir/node';
import {relative, resolve} from 'node:path';
import type * as Typedoc from 'typedoc';

/**
 * Rewrites a typedoc config's entry points and output path relative to the process's cwd, which
 * TypeDoc resolves them against, with forward slashes. When `virmator docs` runs from a mono-repo
 * root, the cwd is the root rather than the package, and TypeDoc rejects globs that use Windows
 * path separators. A package's own typedoc config may build either kind of path.
 *
 * @category Internal
 */
export function normalizeTypedocPaths({
    config,
    packageDir,
}: Readonly<{
    config: Readonly<Partial<Typedoc.TypeDocOptions>>;
    /** Directory of the package being documented. Relative paths in `config` resolve against it. */
    packageDir: string;
}>): Partial<Typedoc.TypeDocOptions> {
    function normalizePath(path: string) {
        return normalizeTypedocPath({
            path,
            packageDir,
        });
    }

    return {
        ...config,
        ...(config.entryPoints
            ? {
                  entryPoints: config.entryPoints.map((entryPoint) => {
                      return normalizePath(entryPoint);
                  }),
              }
            : {}),
        ...(config.out
            ? {
                  out: normalizePath(config.out),
              }
            : {}),
    };
}

function normalizeTypedocPath({
    path,
    packageDir,
}: Readonly<{
    path: string;
    packageDir: string;
}>): string {
    /** Keep TypeDoc's glob negation prefix out of path resolution. */
    const negation = path.startsWith('!') ? '!' : '';
    /**
     * Relative to the cwd, so `toPosixPath` never sees a drive letter and TypeDoc glob-escapes the
     * cwd itself.
     */
    const cwdRelativePath =
        relative(process.cwd(), resolve(packageDir, path.slice(negation.length))) || '.';

    /** On POSIX a backslash is a real glob escape, so only convert separators on Windows. */
    /* node:coverage ignore next 3 */
    const posixPath = isOperatingSystem(OperatingSystem.Windows)
        ? toPosixPath(cwdRelativePath)
        : cwdRelativePath;

    return negation + posixPath;
}
