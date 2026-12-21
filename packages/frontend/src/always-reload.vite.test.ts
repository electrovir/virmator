import {assert, assertWrap} from '@augment-vir/assert';
import {removeColor} from '@augment-vir/common';
import {describe, it} from '@augment-vir/test';
import {X509Certificate, type X509CheckOptions} from 'node:crypto';
import {mock} from 'node:test';
import {rootCertificates} from 'node:tls';
import {createLogger, createServer} from 'vite';
import {alwaysReloadPlugin} from './always-reload.vite.js';

async function createReloadServer(enableAutomaticViteSubdomain?: boolean) {
    const messages: string[] = [];
    const logger = createLogger();
    logger.info = (message) => {
        messages.push(removeColor(message));
    };
    const server = await createServer({
        configFile: false,
        customLogger: logger,
        optimizeDeps: {
            noDiscovery: true,
        },
        server: {
            middlewareMode: true,
            ws: false,
            watch: {
                ignored() {
                    return true;
                },
            },
            https: {
                cert: Buffer.from(assertWrap.isDefined(rootCertificates[0])),
            },
        },
        plugins: [
            alwaysReloadPlugin({
                enableAutomaticViteSubdomain,
            }),
        ],
    });
    return {
        logger,
        server,
        messages,
    };
}

describe(alwaysReloadPlugin.name, () => {
    [
        undefined,
        true,
    ].forEach((enableAutomaticViteSubdomain) => {
        it(`logs ${enableAutomaticViteSubdomain ? 'all' : 'only explicit'} certificate hosts at startup and reload`, async () => {
            const {server, messages, logger} = await createReloadServer(
                enableAutomaticViteSubdomain,
            );
            const generated = 'https://vite.example.test:5173/';
            const explicit = 'https://vite.explicit.test:5173/';
            const network = 'https://192.0.2.1:5173/';
            mock.method(
                X509Certificate.prototype,
                'checkHost',
                (host: string, {wildcards}: Readonly<X509CheckOptions> = {}) => {
                    if (host === 'vite.example.test') {
                        return wildcards === false ? undefined : '*.example.test';
                    }
                    return host;
                },
            );
            try {
                server.resolvedUrls = {
                    local: [
                        generated,
                        explicit,
                    ],
                    network: [
                        network,
                    ],
                };
                server.printUrls();
                server.watcher.emit('change', 'app.ts');
                const expected = [
                    ...(enableAutomaticViteSubdomain ? [generated] : []),
                    explicit,
                    network,
                ];
                assert.deepEquals(messages.pop()?.split('\n'), [
                    'page reload app.ts',
                    ...expected.map((url) => `    ${url}`),
                ]);
                assert.deepEquals(
                    messages.map((message) => message.match(/https:\/\/\S+/)?.[0]),
                    expected,
                );
                assert.isTrue(server.resolvedUrls.local.includes(generated));
                logger.info(`  ➜  Local:   ${generated}`);
                assert.isTrue(messages.at(-1)?.includes(generated));
            } finally {
                mock.restoreAll();
                await server.close();
            }
        });
    });
});
