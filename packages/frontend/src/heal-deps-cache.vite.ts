import {createBlockingInterval} from '@augment-vir/common';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {type PluginOption} from 'vite';

/**
 * Restarts the dev server (with a forced dependency re-optimization) when Vite's dep optimizer
 * cache gets deleted out from under it, such as by `npm install` or by another `vite --force`
 * server sharing the same `node_modules`. Without this, Vite keeps serving 504 "Outdated Optimize
 * Dep" responses for the deleted files forever and the page stays blank.
 *
 * @category Util
 */
export function healDepsCachePlugin(): PluginOption {
    return {
        name: 'healDepsCachePlugin',
        apply: 'serve',
        configureServer(server) {
            const httpServer = server.httpServer;
            /**
             * Middleware mode has no HTTP server whose `close` event can stop the poll, and the
             * surrounding app owns restarts there anyway.
             */
            if (!httpServer) {
                return;
            }

            const metadataPath = join(server.config.cacheDir, 'deps', '_metadata.json');
            /**
             * `--force` wipes the cache at startup and the optimizer only writes it once the first
             * page load finishes crawling imports, so stay disarmed until the cache has existed.
             */
            let hasSeenMetadata = false;
            /**
             * Vite's own re-optimizations swap in the new cache with two renames, which can leave a
             * brief gap. Only a cache that stays missing across polls counts as deleted.
             */
            let missingPollCount = 0;

            const poll = createBlockingInterval(
                async () => {
                    if (existsSync(metadataPath)) {
                        hasSeenMetadata = true;
                        missingPollCount = 0;
                        return;
                    } else if (!hasSeenMetadata) {
                        return;
                    }

                    missingPollCount++;
                    if (missingPollCount < 2) {
                        return;
                    }

                    hasSeenMetadata = false;
                    missingPollCount = 0;
                    server.config.logger.warn(
                        'Dependency optimizer cache was deleted. Restarting dev server to rebuild it.',
                        {
                            timestamp: true,
                        },
                    );
                    /** Connected pages reload on their own once the restarted server is reachable. */
                    await server.restart(true);
                },
                {
                    milliseconds: 500,
                },
            );
            poll.intervalId.unref();

            /** Each restart creates a new HTTP server and runs this hook again. */
            httpServer.once('close', poll.clearInterval);
        },
    };
}
