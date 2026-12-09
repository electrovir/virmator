import {extname} from 'node:path';

const testFileExtensions = [
    '.js',
    '.jsx',
    '.cjs',
    '.mjs',
    '.ts',
    '.tsx',
    '.cts',
    '.mts',
];

/**
 * Removes one pair of matching quotes wrapped around an arg. cmd.exe, which runs npm scripts on
 * Windows, passes single quotes through, so a script like `virmator test node 'src/**\/*.test.ts'`
 * hands virmator the quotes too.
 */
export function stripWrappingQuotes(arg: string): string {
    const firstChar = arg[0];

    if (arg.length >= 2 && (firstChar === "'" || firstChar === '"') && arg.endsWith(firstChar)) {
        return arg.slice(1, -1);
    } else {
        return arg;
    }
}

/** Whether a CLI arg names test files (a path or glob) rather than being a flag or other arg. */
export function isTestFileArg(arg: string): boolean {
    return !arg.startsWith('-') && testFileExtensions.includes(extname(arg));
}

/**
 * Quotes a test file path or glob for a bash command so that the test runner, not bash, expands it.
 * Bash's own `**` only matches a single directory level. Backslashes become forward slashes, which
 * every test runner accepts on Windows, because single quotes would keep them literal.
 */
export function quoteTestFileArg(arg: string): string {
    const escapedArg = arg.replaceAll('\\', '/').replaceAll("'", String.raw`'\''`);
    return `'${escapedArg}'`;
}
