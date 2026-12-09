import {assertWrap, check} from '@augment-vir/assert';
import {
    escapeStringForRegExp,
    getObjectTypedValues,
    HttpStatus,
    type PartialWithUndefined,
    type SelectFrom,
} from '@augment-vir/common';
import {findConfigFile, loadConfig} from 'config-vir';
import {networkInterfaces} from 'node:os';
import {join, resolve} from 'node:path';
import {defineShape} from 'object-shape-tester';
import {buildUrl, parseUrl} from 'url-vir';
import {type PluginOption, type ViteDevServer} from 'vite';

/**
 * Options for proxying requests from the Vite dev server to a local backend.
 *
 * @category Internal
 */
export type BackendProxyOptions = {
    /** The port the local backend listens on. */
    backendPort: number;
} & PartialWithUndefined<{
    /**
     * Requests under this path are proxied to the backend with this path removed, so `/api/users`
     * reaches the backend as `/users`.
     *
     * @default '/api'
     */
    proxyPath: string;
    /**
     * Reads the local frontend config from this file instead of
     * `.not-committed/virmator-frontend.*`. Relative paths resolve from the git repo root. Unlike
     * the default location, this file must exist.
     */
    localConfigPath: string;
}>;

/**
 * Shape of the machine-local frontend config, read from any config file type that `config-vir`
 * supports at `.not-committed/virmator-frontend.*` in the git repo root.
 *
 * @category Internal
 */
export const localFrontendConfigShape = defineShape({
    /**
     * Full origins, such as `https://my-app.example.ts.net`, that may send requests through the
     * backend proxy on top of the addresses the dev server itself listens on. Their host names are
     * also added to Vite's `server.allowedHosts`.
     */
    backendProxyOrigins: [''],
});

/**
 * Type for a `.not-committed/virmator-frontend.ts` config file: `export default
 * {backendProxyOrigins: []} satisfies LocalFrontendConfig;`
 *
 * @category Main
 */
export type LocalFrontendConfig = typeof localFrontendConfigShape.runtimeType;

/**
 * Loads the `backendProxyOrigins` that {@link backendProxyPlugin} accepts on top of the dev server's
 * own addresses, so a backend can trust the same origins. Returns an empty array when the default
 * `.not-committed/virmator-frontend.*` file doesn't exist.
 *
 * @category Util
 * @throws When a configured origin has a path, query, or anything else beyond a bare origin, or
 *   when an explicit `localConfigPath` doesn't exist.
 */
export async function loadBackendProxyOrigins({
    repoRootPath,
    localConfigPath,
}: Readonly<
    {
        /** The git repo root, which holds the `.not-committed` folder. */
        repoRootPath: string;
    } & SelectFrom<BackendProxyOptions, {localConfigPath: true}>
>) {
    const configPath = localConfigPath
        ? resolve(
              assertWrap.isTruthy(
                  repoRootPath,
                  `No git repo root found to resolve '${localConfigPath}' from.`,
              ),
              localConfigPath,
          )
        : repoRootPath &&
          (await findConfigFile({
              directory: join(repoRootPath, '.not-committed'),
              baseName: 'virmator-frontend',
          }));

    if (!configPath) {
        return [];
    }

    const {backendProxyOrigins} = await loadConfig({
        configPath,
        configShape: localFrontendConfigShape,
    });

    backendProxyOrigins.forEach((origin) => {
        if (!URL.canParse(origin) || parseUrl(origin).origin !== origin) {
            throw new Error(
                `Invalid backend proxy origin '${origin}' in '${configPath}'. Use only a protocol, host name, and optional port, such as 'https://my-app.example.ts.net'.`,
            );
        }
    });

    return backendProxyOrigins;
}

function readServerOrigins({
    server,
    isHttps,
}: Readonly<{
    server: Readonly<SelectFrom<ViteDevServer, {resolvedUrls: true; httpServer: true}>>;
    isHttps: boolean | undefined;
}>) {
    const resolvedOrigins = [
        ...(server.resolvedUrls?.local || []),
        ...(server.resolvedUrls?.network || []),
    ].map((url) => parseUrl(url).origin);
    const address = server.httpServer?.address();

    if (!address || check.isString(address)) {
        return resolvedOrigins;
    }

    /**
     * `resolvedUrls` only lists the URLs Vite prints at startup: it shows `127.0.0.1` as
     * `localhost` and leaves out IPv6 addresses, even when the server listens on them.
     */
    const isWildcard = address.address === '::' || address.address === '0.0.0.0';
    const listeningAddresses = isWildcard
        ? getObjectTypedValues(networkInterfaces())
              .flat()
              .filter(check.isDefined)
              .filter((detail) => address.address === '::' || detail.family === 'IPv4')
              .map((detail) => detail.address)
        : [
              address.address,
          ];

    return [
        ...resolvedOrigins,
        ...listeningAddresses.map((listeningAddress) => {
            return buildUrl({
                protocol: isHttps ? 'https' : 'http',
                hostname: listeningAddress.includes(':')
                    ? `[${listeningAddress}]`
                    : listeningAddress,
                port: address.port,
            }).origin;
        }),
    ];
}

/**
 * Proxies requests under a path to a local backend, but only for pages loaded from an allowed
 * origin: any address the dev server listens on plus the `backendProxyOrigins` from the local
 * frontend config. The `Origin` header is forwarded unchanged, so the backend must trust those same
 * origins. Requests without browser headers, such as from `curl`, are always proxied, so when the
 * dev server is reachable over a network, so is the backend. WebSocket connections are not
 * proxied.
 *
 * @category Util
 */
export function backendProxyPlugin({
    backendPort,
    proxyPath = '/api',
    localConfigPath,
    isHttps,
    repoRootPath,
}: Readonly<
    BackendProxyOptions & {
        isHttps?: boolean | undefined;
        /**
         * The git repo root. The local frontend config is read from its `.not-committed` folder,
         * and a relative `localConfigPath` resolves from it.
         */
        repoRootPath: string;
    }
>): PluginOption {
    const extraOriginsPromise = loadBackendProxyOrigins({
        repoRootPath,
        localConfigPath,
    });
    /**
     * Only the serve-only hooks below await this, so without a handler a failed load crashes the
     * process during `vite build` or before Vite calls `config()`. The hooks still rethrow it.
     */
    extraOriginsPromise.catch(() => undefined);
    /**
     * Vite's proxy matches plain string keys with `startsWith`, which would also catch sibling
     * paths like `/apiary`. Keys starting with `^` are matched as regular expressions instead.
     */
    const proxyPathPattern = `^${escapeStringForRegExp(proxyPath)}(?=[/?]|$)`;

    return {
        name: 'backendProxyPlugin',
        apply: 'serve',
        async config() {
            const extraOrigins = await extraOriginsPromise;

            return {
                server: {
                    allowedHosts: extraOrigins.map((origin) => parseUrl(origin).hostname),
                    proxy: {
                        [proxyPathPattern]: {
                            target: buildUrl({
                                protocol: isHttps ? 'https' : 'http',
                                hostname: 'localhost',
                                port: backendPort,
                            }).origin,
                            /** Local dev certificates are usually self-signed. */
                            secure: false,
                            rewrite(path) {
                                const backendPath = path.slice(proxyPath.length);
                                return backendPath.startsWith('/')
                                    ? backendPath
                                    : `/${backendPath}`;
                            },
                        },
                    },
                },
            };
        },
        async configureServer(server) {
            const extraOrigins = await extraOriginsPromise;
            const proxyPathRegExp = new RegExp(proxyPathPattern);

            /**
             * Middlewares added here run before Vite's own proxy middleware. This isn't mounted on
             * `proxyPath` because Connect's prefix matching differs from the proxy's, such as for
             * `/api.json`.
             */
            server.middlewares.use((request, response, next) => {
                if (!request.url || !proxyPathRegExp.test(request.url)) {
                    next();
                    return;
                }

                const origin = request.headers.origin;
                /**
                 * Browsers omit `Origin` on same-origin GET requests and on cross-site GET requests
                 * that don't use CORS, such as an `<img>` tag. `Sec-Fetch-Site` tells those apart.
                 * Clients that send neither header are not browsers, and they could forge either
                 * header anyway.
                 */
                const fetchSite = request.headers['sec-fetch-site'];
                const isAllowed = origin
                    ? [
                          ...readServerOrigins({
                              server,
                              isHttps,
                          }),
                          ...extraOrigins,
                      ].includes(origin)
                    : !fetchSite || fetchSite === 'same-origin' || fetchSite === 'none';

                if (!isAllowed) {
                    response.statusCode = HttpStatus.Forbidden;
                    response.end(
                        `Origin '${origin || fetchSite || ''}' is not allowed through the backend proxy.`,
                    );
                    return;
                }

                next();
            });
        },
    };
}
