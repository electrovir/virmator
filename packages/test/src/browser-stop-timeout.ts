import {convertDuration, type AnyDuration} from '@date-vir/duration';

/**
 * How long web-test-runner waits for a browser to close before giving up on it.
 *
 * @category Internal
 */
export const defaultBrowserStopTimeout: Readonly<AnyDuration> = {
    minutes: 1,
};

/**
 * The parts of a web-test-runner browser launcher that {@link withBrowserStopTimeout} uses.
 *
 * @category Internal
 */
export type StoppableLauncher = {
    name: string;
    stop?: (() => Promise<void>) | undefined;
};

/**
 * Stops waiting on a browser that won't close. In non-watch mode, web-test-runner exits only once
 * every launcher's `stop()` resolves, with no timeout, and on Windows CI one of them sometimes
 * never does, hanging the job after every test passed. Playwright force-kills its browsers when the
 * process exits, so giving up here leaves nothing behind.
 *
 * Replaces the one method rather than wrapping the launcher in a new object, because plugins reach
 * for launcher methods beyond the documented interface.
 *
 * @category Internal
 */
export function withBrowserStopTimeout<const Launcher extends StoppableLauncher>(
    launcher: Launcher,
    timeout: Readonly<AnyDuration> = defaultBrowserStopTimeout,
): Launcher {
    const stop = launcher.stop?.bind(launcher);

    if (!stop) {
        return launcher;
    }

    const timeoutMs = convertDuration(timeout, {
        milliseconds: true,
    }).milliseconds;

    launcher.stop = async () => {
        let timeoutId: ReturnType<typeof setTimeout> | undefined;
        const timedOut = new Promise<void>((resolve) => {
            timeoutId = setTimeout(() => {
                console.warn(
                    `${launcher.name} did not close within ${timeoutMs / 1000}s; no longer waiting for it (Playwright kills it on exit).`,
                );
                resolve();
            }, timeoutMs);
        });

        try {
            await Promise.race([
                stop(),
                timedOut,
            ]);
        } finally {
            clearTimeout(timeoutId);
        }
    };

    return launcher;
}
