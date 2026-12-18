import {assert, assertWrap, check} from '@augment-vir/assert';
import {HttpStatus, type PartialWithUndefined} from '@augment-vir/common';
import {describe, it} from '@augment-vir/test';
import {once} from 'node:events';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {createServer as createHttpServer} from 'node:http';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {buildUrl, parseUrl} from 'url-vir';
import {createServer as createViteServer} from 'vite';
import {backendProxyPlugin, loadBackendProxyOrigins} from './backend-proxy.vite.js';

const extraOrigin = 'https://my-app.example.ts.net';
const evilOrigin = 'https://evil.example.com';

async function withProxy(
    {
        localConfigPath,
        writtenConfigPath = join('.not-committed', 'virmator-frontend.ts'),
        configOrigins = [
            extraOrigin,
        ],
        host = true,
    }: Readonly<
        PartialWithUndefined<{
            host: string | true;
            localConfigPath: string;
            configOrigins: ReadonlyArray<string>;
            /** Relative to the fake repo root. */
            writtenConfigPath: string;
        }>
    >,
    callback: (
        params: Readonly<{
            frontendOrigin: string;
            lanOrigin: string | undefined;
            allowedHosts: unknown;
            receivedRequests: ReadonlyArray<{
                origin: string | undefined;
                url: string | undefined;
            }>;
        }>,
    ) => Promise<void>,
) {
    const repoRootPath = await mkdtemp(join(tmpdir(), 'virmator-backend-proxy-'));
    const receivedRequests: {
        origin: string | undefined;
        url: string | undefined;
    }[] = [];
    const backend = createHttpServer((request, response) => {
        receivedRequests.push({
            origin: request.headers.origin,
            url: request.url,
        });
        response.end('ok');
    });

    try {
        /** The local config is a `.ts` file, which tsx only loads as ESM inside an ESM package. */
        await writeFile(
            join(repoRootPath, 'package.json'),
            JSON.stringify({
                type: 'module',
            }),
        );
        await mkdir(dirname(join(repoRootPath, writtenConfigPath)), {
            recursive: true,
        });
        await writeFile(
            join(repoRootPath, writtenConfigPath),
            `export default {backendProxyOrigins: ${JSON.stringify(configOrigins)}};`,
        );

        /**
         * No host, so the backend accepts both IPv4 and IPv6. The proxy targets `localhost`, and
         * Node tries each address it resolves to with a 250ms limit per attempt. Bound to only one
         * family, a slow attempt on a loaded CI runner falls through to the other family, gets
         * refused, and the proxy answers 502.
         */
        backend.listen(0);
        await once(backend, 'listening');
        const backendAddress = backend.address();
        if (!backendAddress || check.isString(backendAddress)) {
            throw new Error('The fake backend did not listen on a port.');
        }

        const viteServer = await createViteServer({
            configFile: false,
            root: repoRootPath,
            logLevel: 'silent',
            server: {
                host,
                port: 0,
            },
            plugins: [
                backendProxyPlugin({
                    backendPort: backendAddress.port,
                    repoRootPath,
                    localConfigPath,
                }),
            ],
        });

        try {
            await viteServer.listen();
            const lanUrl = viteServer.resolvedUrls?.network[0];

            await callback({
                frontendOrigin: parseUrl(assertWrap.isDefined(viteServer.resolvedUrls?.local[0]))
                    .origin,
                lanOrigin: lanUrl ? parseUrl(lanUrl).origin : undefined,
                allowedHosts: viteServer.config.server.allowedHosts,
                receivedRequests,
            });
        } finally {
            await viteServer.close();
        }
    } finally {
        backend.close();
        await rm(repoRootPath, {
            recursive: true,
            force: true,
        });
    }
}

describe(backendProxyPlugin.name, () => {
    it('only proxies requests from allowed origins', async () => {
        await withProxy({}, async ({frontendOrigin, lanOrigin, allowedHosts, receivedRequests}) => {
            const requests: {
                path: string;
                headers: Record<string, string>;
                expectedStatus: HttpStatus;
                /** The path the backend receives, when it differs from `path` minus `/api`. */
                backendPath?: string | undefined;
            }[] = [
                {
                    path: '/api/local',
                    headers: {
                        origin: frontendOrigin,
                    },
                    expectedStatus: HttpStatus.Ok,
                },
                ...(lanOrigin
                    ? [
                          {
                              path: '/api/lan',
                              headers: {
                                  origin: lanOrigin,
                              },
                              expectedStatus: HttpStatus.Ok,
                          },
                      ]
                    : []),
                {
                    path: '/api/ipv4-loopback',
                    headers: {
                        origin: buildUrl(frontendOrigin, {
                            hostname: '127.0.0.1',
                        }).origin,
                    },
                    expectedStatus: HttpStatus.Ok,
                },
                {
                    path: '/api/ipv6-loopback',
                    headers: {
                        origin: buildUrl(frontendOrigin, {
                            hostname: '[::1]',
                        }).origin,
                    },
                    expectedStatus: HttpStatus.Ok,
                },
                {
                    path: '/api/extra',
                    headers: {
                        origin: extraOrigin,
                    },
                    expectedStatus: HttpStatus.Ok,
                },
                {
                    path: '/api/same-origin-get',
                    headers: {
                        'sec-fetch-site': 'same-origin',
                    },
                    expectedStatus: HttpStatus.Ok,
                },
                {
                    path: '/api/not-a-browser',
                    headers: {},
                    expectedStatus: HttpStatus.Ok,
                },
                {
                    path: '/api/evil',
                    headers: {
                        origin: evilOrigin,
                    },
                    expectedStatus: HttpStatus.Forbidden,
                },
                {
                    path: '/api?query=1',
                    headers: {
                        origin: frontendOrigin,
                    },
                    expectedStatus: HttpStatus.Ok,
                    backendPath: '/?query=1',
                },
                {
                    path: '/apiary',
                    headers: {
                        origin: evilOrigin,
                    },
                    expectedStatus: HttpStatus.NotFound,
                },
                {
                    path: '/api/cross-site-image',
                    headers: {
                        'sec-fetch-site': 'cross-site',
                    },
                    expectedStatus: HttpStatus.Forbidden,
                },
                {
                    path: '/api/same-site-image',
                    headers: {
                        'sec-fetch-site': 'same-site',
                    },
                    expectedStatus: HttpStatus.Forbidden,
                },
            ];

            const statuses = await Promise.all(
                requests.map(async ({path, headers}) => {
                    const response = await fetch(
                        buildUrl(frontendOrigin, {
                            pathname: path,
                        }).href,
                        {
                            headers,
                        },
                    );
                    return response.status;
                }),
            );

            assert.deepEquals(
                statuses,
                requests.map(({expectedStatus}) => expectedStatus),
            );
            assert.deepEquals(
                receivedRequests.toSorted((a, b) => (a.url || '').localeCompare(b.url || '')),
                requests
                    .filter(({expectedStatus}) => expectedStatus === HttpStatus.Ok)
                    .map(({path, headers, backendPath}) => {
                        return {
                            origin: headers.origin,
                            url: backendPath || path.slice('/api'.length),
                        };
                    })
                    .toSorted((a, b) => a.url.localeCompare(b.url)),
            );
            assert.deepEquals(allowedHosts, [
                'my-app.example.ts.net',
            ]);
        });
    });
    it('reads the local config from an overridden path', async () => {
        await withProxy(
            {
                localConfigPath: join('configs', 'local-frontend.ts'),
                writtenConfigPath: join('configs', 'local-frontend.ts'),
            },
            ({allowedHosts}) => {
                assert.deepEquals(allowedHosts, [
                    'my-app.example.ts.net',
                ]);
                return Promise.resolve();
            },
        );
    });
    it('rejects an overridden local config path that does not exist', async () => {
        await assert.throws(
            withProxy(
                {
                    localConfigPath: 'missing-frontend-config.ts',
                },
                () => Promise.resolve(),
            ),
        );
    });
    it('rejects a configured origin that is not a bare origin', async () => {
        await assert.throws(
            withProxy(
                {
                    configOrigins: [
                        `${extraOrigin}/`,
                    ],
                },
                () => Promise.resolve(),
            ),
            {
                matchMessage: 'Invalid backend proxy origin',
            },
        );
    });
    it('only trusts addresses the dev server listens on', async () => {
        await withProxy(
            {
                host: '127.0.0.1',
            },
            async ({frontendOrigin}) => {
                const statuses = await Promise.all(
                    [
                        '127.0.0.1',
                        '[::1]',
                        'localhost',
                    ].map(async (hostname) => {
                        const response = await fetch(
                            buildUrl(frontendOrigin, {
                                pathname: '/api/loopback',
                            }).href,
                            {
                                headers: {
                                    origin: buildUrl(frontendOrigin, {
                                        hostname,
                                    }).origin,
                                },
                            },
                        );
                        return response.status;
                    }),
                );

                assert.deepEquals(statuses, [
                    HttpStatus.Ok,
                    HttpStatus.Forbidden,
                    HttpStatus.Forbidden,
                ]);
            },
        );
    });
});

describe(loadBackendProxyOrigins.name, () => {
    async function withRepoRoot(callback: (repoRootPath: string) => Promise<void>) {
        const repoRootPath = await mkdtemp(join(tmpdir(), 'virmator-backend-proxy-origins-'));
        try {
            await callback(repoRootPath);
        } finally {
            await rm(repoRootPath, {
                recursive: true,
                force: true,
            });
        }
    }

    it('reads origins from the default local config', async () => {
        await withRepoRoot(async (repoRootPath) => {
            await mkdir(join(repoRootPath, '.not-committed'));
            await writeFile(
                join(repoRootPath, '.not-committed', 'virmator-frontend.json'),
                JSON.stringify({
                    backendProxyOrigins: [
                        extraOrigin,
                    ],
                }),
            );

            assert.deepEquals(
                await loadBackendProxyOrigins({
                    repoRootPath,
                }),
                [
                    extraOrigin,
                ],
            );
        });
    });
    it('returns no origins when the default local config does not exist', async () => {
        await withRepoRoot(async (repoRootPath) => {
            assert.deepEquals(
                await loadBackendProxyOrigins({
                    repoRootPath,
                }),
                [],
            );
        });
    });
});
