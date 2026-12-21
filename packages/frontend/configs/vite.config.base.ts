import {log, logColors, replaceExtension} from '@augment-vir/common';
import {alwaysReloadPlugin} from '@virmator/frontend/src/always-reload.vite.js';
import {
    backendProxyPlugin,
    type BackendProxyOptions,
} from '@virmator/frontend/src/backend-proxy.vite.js';
import {healDepsCachePlugin} from '@virmator/frontend/src/heal-deps-cache.vite.js';
import {existsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {basename, dirname, join, relative} from 'node:path';
import {type UserConfig, type UserConfigExport} from 'vite';

function createBasePlugins(enableAutomaticViteSubdomain?: boolean) {
    return [
        alwaysReloadPlugin({
            enableAutomaticViteSubdomain,
        }),
        healDepsCachePlugin(),
    ] as const;
}

export const basePlugins = createBasePlugins();

const httpsOptions = process.env.HTTPS_CERT_PATH
    ? {
          cert: await readFile(process.env.HTTPS_CERT_PATH),
          key: await readFile(
              replaceExtension({
                  path: process.env.HTTPS_CERT_PATH,
                  newExtension: '.key',
              }),
          ),
      }
    : undefined;

export function findGitRepoRoot(dir: string): string {
    if (existsSync(join(dir, '.git'))) {
        return dir;
    }

    const nextDir = dirname(dir);

    if (nextDir === dir) {
        // failed to find an ancestor dir with a .git folder
        return '';
    }

    return findGitRepoRoot(nextDir);
}

export type BaseConfigOptions = {
    /** If your prod deploy is going to be GitHub pages, set this to true. */
    forGitHubPages: boolean;
    /**
     * Path to the package directory that owns this vite config. Should most likely be left empty or
     * set to resolve(__dirname, '..').
     */
    packageDirPath?: string;
    /** Disables printing of server directory paths. */
    disableStartupLogs?: boolean;
    /** Show the vite subdomain generated from a wildcard certificate in startup and reload logs. */
    enableAutomaticViteSubdomain?: boolean | undefined;
    /**
     * Proxies dev server requests under a path to a local backend, only for pages loaded from the
     * dev server's own addresses or from the `backendProxyOrigins` in the local frontend config:
     * the repo's `.not-committed/virmator-frontend.*` file, or `backendProxy.localConfigPath`.
     */
    backendProxy?: BackendProxyOptions | undefined;
};

export type ConfigPaths = {
    srcDir: string;
    staticDir: string;
    outDir: string;
    cwd: string;
};

export type OverrideCallback = (
    baseConfig: Readonly<UserConfig>,
    basePaths: Readonly<ConfigPaths>,
) => UserConfig | Promise<UserConfig>;

const externalDeps: string[] = [
    /** These are specified, but not actually used in a browser, in `@augment-vir/common` exports. */
    'node:util',
    'node:path',
    /** Imported in object-shape-tester but only in backend code. */
    'node:fs/promises',

    /** This is specified, but not actually used in a browser, in `@augment-vir/test` exports. */
    '@playwright/test',
    /** For extra measure, also block playwright. */
    'playwright',
];

export function createBaseConfig({
    forGitHubPages,
    packageDirPath,
    enableAutomaticViteSubdomain,
    backendProxy,
}: BaseConfigOptions): {
    baseConfig: UserConfig;
    basePaths: ConfigPaths;
} {
    const cwd = packageDirPath || process.cwd();

    const basePath: string =
        forGitHubPages && process.env.CI ? `/${basename(findGitRepoRoot(cwd))}` : '/';

    const srcDir = join(cwd, 'src');
    const staticDir = join(cwd, 'www-static');
    const outDir = join(cwd, 'dist');
    const target = 'es2024'; // This should be kept in sync with `@virmator/compile/configs/tsconfig.base.json`.

    return {
        baseConfig: {
            server: {
                host: true,
                ...(httpsOptions
                    ? {
                          https: httpsOptions,
                      }
                    : {}),
                watch: {
                    ignored: [
                        '**/node_modules/**',
                        '**/.git/**',
                        '**/.history/**',
                    ],
                },
            },
            clearScreen: false,
            base: basePath,
            publicDir: staticDir,
            root: srcDir,
            plugins: [
                ...(enableAutomaticViteSubdomain ? createBasePlugins(true) : basePlugins),
                ...(backendProxy
                    ? [
                          backendProxyPlugin({
                              ...backendProxy,
                              isHttps: !!httpsOptions,
                              repoRootPath: findGitRepoRoot(cwd),
                          }),
                      ]
                    : []),
            ],
            build: {
                outDir,
                emptyOutDir: true,
                target,
                rollupOptions: {
                    external: externalDeps,
                },
            },
            optimizeDeps: {
                rolldownOptions: {},
                exclude: externalDeps,
                force: true,
            },
        },
        basePaths: {
            cwd,
            outDir,
            srcDir,
            staticDir,
        },
    };
}

export async function combineConfigs(
    baseConfigOptions: BaseConfigOptions,
    overrideCallback: OverrideCallback | undefined,
): Promise<UserConfig> {
    const {baseConfig, basePaths} = createBaseConfig(baseConfigOptions);
    const fullConfig = overrideCallback
        ? await overrideCallback(baseConfig, basePaths)
        : baseConfig;

    if (!baseConfigOptions.disableStartupLogs) {
        log.faint(
            `public dir: ${logColors.info}${relative(process.cwd(), fullConfig.publicDir || '')}${
                logColors.reset
            }`,
        );
        log.faint(
            `root dir:   ${logColors.info}${relative(process.cwd(), fullConfig.root || '')}${
                logColors.reset
            }`,
        );
        log.faint(
            `out dir:    ${logColors.info}${relative(
                process.cwd(),
                fullConfig.build?.outDir || '',
            )}${logColors.reset}`,
        );
        log.faint(`base path:  ${logColors.info}${fullConfig.base}${logColors.reset}`);
    }

    return fullConfig;
}

export function defineConfig(
    baseConfigOptions: BaseConfigOptions,
    overrideCallback: OverrideCallback | undefined,
): UserConfigExport {
    return combineConfigs(baseConfigOptions, overrideCallback);
}
