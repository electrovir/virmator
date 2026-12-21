import {check} from '@augment-vir/assert';
import {
    Debounce,
    DebounceStyle,
    ensureArray,
    extractExtension,
    logColors,
    type PartialWithUndefined,
    wrapInTry,
} from '@augment-vir/common';
import {X509Certificate} from 'node:crypto';
import {existsSync, lstatSync, readlinkSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {type ServerOptions} from 'node:https';
import {relative} from 'node:path';
import {stripVTControlCharacters} from 'node:util';
import {parseUrl} from 'url-vir';
import {type HotPayload, type PluginOption} from 'vite';

/**
 * Include actual paths and symlinked target paths if they exist.
 *
 * This is needed because when removing files from the watcher, sym links have be removed with the
 * path to the symlink itself AND the path to the symlink target or the path will still be watched.
 */
function mapToActualPaths(paths: Readonly<string[]>): Readonly<string[]> {
    return paths.reduce((accum: string[], path) => {
        if (existsSync(path)) {
            if (lstatSync(path).isSymbolicLink()) {
                console.info('reading symlink from', path);
                // sym links AND the original path both need to be included
                return accum.concat(readlinkSync(path), path);
            } else {
                return accum.concat(path);
            }
        } else {
            return accum;
        }
    }, []);
}

async function readCertificates(cert: ServerOptions['cert']) {
    if (!cert) {
        return [];
    }

    /** Vite resolves a single path but passes entries in certificate arrays through as PEM. */
    const values = check.isString(cert)
        ? await wrapInTry(() => readFile(cert), {
              fallbackValue: cert,
          })
        : cert;
    return ensureArray(values)
        .map((value) => {
            return wrapInTry(() => new X509Certificate(value), {
                fallbackValue: undefined,
            });
        })
        .filter(check.isDefined);
}

/**
 * There are similar plugins out there that try to do this but they aren't aggressive enough. This
 * plugin literally always reloads on save, no questions asked.
 *
 * @category Util
 */
export function alwaysReloadPlugin({
    exclusions = [],
    inclusions = [],
    enableAutomaticViteSubdomain,
}: Readonly<
    PartialWithUndefined<{
        exclusions: string[];
        /** Inclusions apply after exclusions so they will override exclusions. */
        inclusions: string[];
        enableAutomaticViteSubdomain: boolean;
    }>
> = {}): PluginOption {
    return {
        name: 'alwaysReloadPlugin',
        apply: 'serve',
        config() {
            return {
                server: {
                    watch: {
                        disableGlobbing: false,
                    },
                },
            };
        },
        handleHotUpdate() {
            return [];
        },
        async configureServer(server) {
            /**
             * Vite still sends an HTML reload with an empty module list. Keep other client
             * messages, including plugin errors, and let the watcher reload through server.ws.
             */
            const clientHot = server.environments.client.hot;
            server.environments.client.hot = {
                ...clientHot,
                send(payload: HotPayload | string, data?: unknown) {
                    if (check.isString(payload)) {
                        return clientHot.send(payload, data);
                    } else if (
                        payload.type === 'full-reload' &&
                        !payload.triggeredBy &&
                        (server.config.server.middlewareMode
                            ? payload.path === '*'
                            : extractExtension(payload.path || '').extension === '.html')
                    ) {
                        return;
                    }
                    clientHot.send(payload);
                },
            };

            /**
             * Vite substitutes "vite" for wildcard DNS labels. Keep resolvedUrls intact because the
             * backend proxy also uses them to check request origins.
             */
            const certificates = enableAutomaticViteSubdomain
                ? []
                : await readCertificates(server.config.server.https?.cert);

            function isGeneratedUrl(url: string) {
                if (!certificates.length || !url.startsWith('https://vite.')) {
                    return false;
                }
                const {hostname} = parseUrl(url);
                return (
                    certificates.some((certificate) => {
                        return certificate.checkHost(hostname)?.startsWith('*.');
                    }) &&
                    !certificates.some((certificate) => {
                        return certificate.checkHost(hostname, {
                            wildcards: false,
                        });
                    })
                );
            }

            /** Vite can share the supplied logger across servers. Only filter during printUrls. */
            const printUrls = server.printUrls.bind(server);
            server.printUrls = () => {
                const {logger} = server.config;
                // eslint-disable-next-line @typescript-eslint/unbound-method
                const info = logger.info;
                logger.info = (message, options) => {
                    const localUrl =
                        stripVTControlCharacters(message).match(/^\s*➜\s+Local:\s+(\S+)/)?.[1];
                    if (!localUrl || !isGeneratedUrl(localUrl)) {
                        info.call(logger, message, options);
                    }
                };
                try {
                    printUrls();
                } finally {
                    logger.info = info;
                }
            };

            /** Ignore Vite's built-in extra page reload logging as this will duplicate our messages. */
            const clientLogger = server.environments.client.logger;
            const clientInfo = clientLogger.info.bind(clientLogger);
            clientLogger.info = (message, options) => {
                if (!stripVTControlCharacters(message).startsWith('page reload')) {
                    clientInfo(message, options);
                }
            };

            const reloadDebounce = new Debounce(DebounceStyle.FirstThenLatest, {
                seconds: 1,
            });

            function reloadCallback(path: string) {
                reloadDebounce.execute(() => {
                    /** Vite closes or replaces the watcher on shutdown or restart. */
                    if (!server.watcher.listeners('change').includes(reloadCallback)) {
                        return;
                    }

                    server.ws.send({
                        type: 'full-reload',
                        path: '*',
                    });
                    const urlsSuffix = [
                        ...(server.resolvedUrls?.local || []).filter((url) => !isGeneratedUrl(url)),
                        ...(server.resolvedUrls?.network || []),
                    ]
                        .map((url) => `\n    ${url}`)
                        .join('');
                    server.config.logger.info(
                        `${logColors.success}page reload ${logColors.faint}${relative(
                            process.cwd(),
                            path,
                        )}${urlsSuffix}${logColors.reset}`,
                        {
                            clear: true,
                            timestamp: true,
                        },
                    );
                });
            }

            server.watcher.add(server.config.root);

            if (exclusions.length) {
                server.watcher.unwatch(mapToActualPaths(exclusions));
            }
            // ignore macOS file system metadata stuff
            server.watcher.unwatch('./**/.DS_Store');
            if (inclusions.length) {
                server.watcher.add(mapToActualPaths(inclusions));
            }
            if (server.config.publicDir) {
                server.watcher.add(server.config.publicDir);
            }

            server.watcher.on('change', reloadCallback);
            server.watcher.on('add', reloadCallback);
            server.watcher.on('unlink', reloadCallback);
        },
    };
}
