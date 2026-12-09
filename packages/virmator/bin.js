#!/usr/bin/env node

/**
 * Plain `node` runs this file (always on Windows, through npm's `.cmd` shim), so it imports only
 * Node built-ins. Any dependency import here can resolve to a mono-repo workspace's TypeScript
 * source (such as `@date-vir/duration` inside date-vir), which only tsx can load.
 */

import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const tsxCliPath = createRequire(import.meta.url).resolve('tsx/cli');
const cliScriptPath = join(import.meta.dirname, 'src', 'cli.script.ts');

const child = spawn(
    process.execPath,
    [
        tsxCliPath,
        cliScriptPath,
        ...process.argv.slice(2),
    ],
    {
        stdio: 'inherit',
    },
);

child.on('error', (error) => {
    console.error(error);
    process.exit(1);
});

child.on('exit', (exitCode, signal) => {
    if (signal) {
        process.kill(process.pid, signal);
    } else {
        process.exit(exitCode ?? 1);
    }
});
