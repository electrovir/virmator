import {assert} from '@augment-vir/assert';
import {describe, it} from '@augment-vir/test';
import {type StoppableLauncher, withBrowserStopTimeout} from './browser-stop-timeout.js';

describe(withBrowserStopTimeout.name, () => {
    it('gives up on a stop that never resolves', async () => {
        const warnings: string[] = [];
        const launcher = withBrowserStopTimeout(
            {
                name: 'Firefox',
                stop() {
                    return new Promise<void>(() => {});
                },
            },
            {
                timeoutMs: 10,
                warn(message) {
                    return warnings.push(message);
                },
            },
        );

        await launcher.stop();

        assert.deepEquals(warnings, [
            'Firefox did not close within 0.01s; no longer waiting for it (Playwright kills it on exit).',
        ]);
    });
    it('passes through a stop that resolves in time', async () => {
        const warnings: string[] = [];
        let stopCount = 0;
        const launcher = withBrowserStopTimeout(
            {
                name: 'Chromium',
                async stop() {
                    stopCount++;
                    await Promise.resolve();
                },
            },
            {
                timeoutMs: 10_000,
                warn(message) {
                    return warnings.push(message);
                },
            },
        );

        await launcher.stop();

        assert.strictEquals(stopCount, 1);
        assert.isEmpty(warnings);
    });
    it('keeps the launcher object and its other methods', () => {
        const original = {
            name: 'WebKit',
            stop() {
                return Promise.resolve();
            },
            getPage() {
                return 'page';
            },
        };

        const wrapped = withBrowserStopTimeout(original);

        assert.strictEquals(wrapped, original);
        assert.strictEquals(wrapped.getPage(), 'page');
    });
    it('leaves launchers without stop alone', () => {
        const launcher: StoppableLauncher = {
            name: 'no-stop',
        };

        assert.strictEquals(withBrowserStopTimeout(launcher), launcher);
        assert.isUndefined(launcher.stop);
    });
});
