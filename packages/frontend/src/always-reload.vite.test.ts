import {assert, assertWrap, check} from '@augment-vir/assert';
import {removeColor, wait} from '@augment-vir/common';
import {describe, it} from '@augment-vir/test';
import {X509Certificate, type X509CheckOptions} from 'node:crypto';
import {mock} from 'node:test';
import {rootCertificates} from 'node:tls';
import {createLogger, createServer, type HotPayload, type PluginOption} from 'vite';
import {alwaysReloadPlugin} from './always-reload.vite.js';

async function createReloadServer(enableAutomaticViteSubdomain?: boolean, plugin?: PluginOption) {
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
            plugin,
        ],
    });
    const sent: string[] = [];
    server.ws.send = (payload: HotPayload | string) => {
        sent.push(check.isString(payload) ? payload : payload.type);
    };
    return {
        sent,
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

    it('avoids duplicate HTML reloads without hiding plugin errors', async () => {
        const {server, sent} = await createReloadServer(undefined, {
            name: 'test-error',
            handleHotUpdate({file}) {
                if (file === 'error.ts') {
                    throw new Error('Expected plugin error.');
                }
            },
        });
        try {
            server.watcher.emit('change', 'index.html');
            server.watcher.emit('change', 'error.ts');
            await wait({
                milliseconds: 200,
            });
            assert.deepEquals(sent, [
                'full-reload',
                'error',
            ]);
        } finally {
            await server.close();
        }
    });

    it('reloads immediately and once for the latest change until the watcher closes', async () => {
        const {server, messages, sent} = await createReloadServer();
        mock.timers.enable({
            apis: [
                'Date',
                'setTimeout',
            ],
        });
        try {
            server.watcher.emit('change', 'first.ts');
            server.watcher.emit('add', 'added.ts');
            server.watcher.emit('unlink', 'removed.ts');
            assert.isLengthExactly(sent, 1);
            mock.timers.tick(999);
            assert.isLengthExactly(sent, 1);
            mock.timers.tick(1);
            assert.isLengthExactly(sent, 2);
            server.watcher.emit('change', 'pending.ts');
            await server.watcher.close();
            mock.timers.tick(2000);
            assert.isLengthExactly(sent, 2);
            assert.deepEquals(messages, [
                'page reload first.ts',
                'page reload removed.ts',
            ]);
        } finally {
            mock.timers.reset();
            await server.close();
        }
    });
});
