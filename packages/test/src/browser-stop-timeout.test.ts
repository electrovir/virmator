import {assert} from '@augment-vir/assert';
import {describe, it} from '@augment-vir/test';
import {type StoppableLauncher, withBrowserStopTimeout} from './browser-stop-timeout.js';

describe(withBrowserStopTimeout.name, () => {
    it('gives up on a stop that never resolves', async () => {
        const launcher = withBrowserStopTimeout(
            {
                name: 'Firefox',
                stop() {
                    return new Promise<void>(() => {});
                },
            },
            {
                milliseconds: 10,
            },
        );

        /** Without the timeout this never settles. */
        assert.isUndefined(await launcher.stop());
    });
    it('passes through a stop that resolves in time', async () => {
        let stopCount = 0;
        const launcher = withBrowserStopTimeout({
            name: 'Chromium',
            async stop() {
                stopCount++;
                await Promise.resolve();
            },
        });

        await launcher.stop();

        assert.strictEquals(stopCount, 1);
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
