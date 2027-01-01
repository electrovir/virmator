import {type VirmatorViteConfig} from './frontend.js';

/** @category Internal */
export function getDevServerArgs(
    {server}: Readonly<VirmatorViteConfig>,
    args: ReadonlyArray<string>,
) {
    const hasBypassFlag = args.some(
        (arg) => arg === '--bypass-lock' || arg.startsWith('--bypass-lock='),
    );
    return [
        '--force',
        ...(server?.enableProcessLock || hasBypassFlag ? [] : ['--bypass-lock']),
        ...args,
    ];
}
