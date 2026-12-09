import {check} from '@augment-vir/assert';
import {RuntimeEnv, type SelectFrom} from '@augment-vir/common';
import {interpolationSafeWindowsPath, toPosixPath} from '@augment-vir/node';
import {
    defineVirmatorPlugin,
    type MonoRepoPackage,
    NpmDepType,
    PackageType,
    VirmatorNoTraceError,
} from '@virmator/core';
import {type TestRunnerConfig} from '@web/test-runner';
import {glob} from 'glob';
import mri from 'mri';
import {existsSync} from 'node:fs';
import {mkdir, rm, writeFile} from 'node:fs/promises';
import {join, relative, sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {footprintDirEnvVarName} from './footprint-dir-env-var.js';
import {isTestFileArg, quoteTestFileArg, stripWrappingQuotes} from './test-file-args.js';

/** Turns on per-test coverage recording. */
const footprintFlag = '--footprint';

/** Clear out stale dumps. */
async function prepareFootprintDumpDir(footprintDumpDir: string): Promise<void> {
    await rm(footprintDumpDir, {
        recursive: true,
        force: true,
    });
    await mkdir(footprintDumpDir, {
        recursive: true,
    });
}

/** Both claim v8's coverage output, so running them together breaks rather than merges. */
function assertFootprintWithoutCoverage({
    isFootprintRun,
    includeCoverage,
}: Readonly<{isFootprintRun: boolean; includeCoverage: boolean}>): void {
    if (isFootprintRun && includeCoverage) {
        throw new VirmatorNoTraceError(
            `'${footprintFlag}' cannot be combined with the 'coverage' command: both need v8's coverage output.`,
        );
    }
}

/**
 * A virmator plugin for running tests.
 *
 * @category Main
 */
export const virmatorTestPlugin = defineVirmatorPlugin(
    import.meta.dirname,
    {
        name: 'Test',
        cliCommands: {
            test: {
                doc: {
                    sections: [
                        `
                            Runs tests. An environment is required.
                        `,
                        `
                            This cannot be run in a mono-repo root, it can only be run for mono-repo sub-packages or a top-level singular package.
                        `,
                        `
                            Pass --footprint to record which functions each test file actually ran, as raw v8 coverage in node_modules/.cache/virmator/footprints. Tests still run normally, coverage is not calculated. This cannot be combined with the coverage command, which needs the same v8 output.
                        `,
                    ],
                    examples: [
                        {
                            title: 'Run tests in a browser',
                            content: 'virmator test web',
                        },
                        {
                            title: 'Record what each test ran',
                            content: 'virmator test node --footprint',
                        },
                        {
                            title: 'Run tests in Node',
                            content: 'virmator test node',
                        },
                    ],
                },
                npmDeps: {
                    '@augment-vir/test': {
                        env: {
                            [RuntimeEnv.Node]: true,
                            [RuntimeEnv.Web]: true,
                        },
                        packageType: {
                            [PackageType.MonoPackage]: true,
                            [PackageType.TopPackage]: true,
                        },
                        type: NpmDepType.Dev,
                    },
                    '@augment-vir/assert': {
                        env: {
                            [RuntimeEnv.Node]: true,
                            [RuntimeEnv.Web]: true,
                        },
                        packageType: {
                            [PackageType.MonoPackage]: true,
                            [PackageType.TopPackage]: true,
                        },
                        type: NpmDepType.Regular,
                    },
                },
                subCommands: {
                    web: {
                        doc: {
                            sections: [
                                `
                                    Runs web tests in a browser using web-test-runner.
                                `,
                            ],
                            examples: [
                                {
                                    content: 'virmator test web',
                                },
                            ],
                        },
                        subCommands: {
                            coverage: {
                                doc: {
                                    sections: [
                                        `
                                            Run tests and calculate code coverage.
                                        `,
                                    ],
                                    examples: [
                                        {
                                            content: 'virmator test web coverage',
                                        },
                                    ],
                                },
                            },
                            update: {
                                doc: {
                                    sections: [
                                        `
                                            Run tests and update snapshots.
                                        `,
                                    ],
                                    examples: [
                                        {
                                            content: 'virmator test web update',
                                        },
                                    ],
                                },
                            },
                        },
                        configFiles: {
                            webTestRunner: {
                                copyFromPath: join('configs', 'web-test-runner.config.mjs'),
                                copyToPath: join('configs', 'web-test-runner.config.mjs'),
                                env: {
                                    [RuntimeEnv.Web]: true,
                                },
                                packageType: {
                                    [PackageType.MonoPackage]: true,
                                    [PackageType.TopPackage]: true,
                                },
                                required: true,
                                configFlags: ['--config'],
                            },
                        },
                        extraInstallCommand: 'npx playwright install --with-deps',
                        npmDeps: {
                            '@web/dev-server-esbuild': {
                                env: {
                                    [RuntimeEnv.Web]: true,
                                },
                                packageType: {
                                    [PackageType.MonoPackage]: true,
                                    [PackageType.TopPackage]: true,
                                },
                                type: NpmDepType.Dev,
                            },
                            '@web/test-runner-playwright': {
                                env: {
                                    [RuntimeEnv.Web]: true,
                                },
                                packageType: {
                                    [PackageType.MonoPackage]: true,
                                    [PackageType.TopPackage]: true,
                                },
                                type: NpmDepType.Dev,
                            },
                            '@web/test-runner': {
                                env: {
                                    [RuntimeEnv.Web]: true,
                                },
                                packageType: {
                                    [PackageType.MonoPackage]: true,
                                    [PackageType.TopPackage]: true,
                                },
                                type: NpmDepType.Dev,
                            },
                            'istanbul-smart-text-reporter': {
                                env: {
                                    [RuntimeEnv.Web]: true,
                                },
                                packageType: {
                                    [PackageType.MonoPackage]: true,
                                    [PackageType.TopPackage]: true,
                                },
                                type: NpmDepType.Dev,
                            },
                            /**
                             * Loading the web-test-runner config pulls in `@augment-vir/node`,
                             * which imports named exports from `typescript` that only exist in v6
                             * and below. Without this pin, npm satisfies that transitive `*` peer
                             * with the latest major and the config fails to load.
                             */
                            typescript: {
                                env: {
                                    [RuntimeEnv.Web]: true,
                                },
                                packageType: {
                                    [PackageType.TopPackage]: true,
                                },
                                type: NpmDepType.Dev,
                            },
                        },
                    },
                    node: {
                        doc: {
                            sections: [
                                `
                                    Runs backend tests in Node.js using its built-in test runner.
                                `,
                            ],
                            examples: [
                                {
                                    content: 'virmator test node',
                                },
                            ],
                        },
                        subCommands: {
                            coverage: {
                                doc: {
                                    sections: [
                                        `
                                            Run tests and calculate code coverage.
                                        `,
                                    ],
                                    examples: [
                                        {
                                            content: 'virmator test node coverage',
                                        },
                                    ],
                                },
                                configFiles: {
                                    c8: {
                                        copyFromPath: join('configs', 'c8.config.json'),
                                        copyToPath: join('configs', 'c8.config.json'),
                                        env: {
                                            [RuntimeEnv.Node]: true,
                                        },
                                        packageType: {
                                            [PackageType.MonoPackage]: true,
                                            [PackageType.TopPackage]: true,
                                        },
                                        required: true,
                                    },
                                },
                                npmDeps: {
                                    c8: {
                                        env: {
                                            [RuntimeEnv.Node]: true,
                                        },
                                        packageType: {
                                            [PackageType.MonoPackage]: true,
                                            [PackageType.TopPackage]: true,
                                        },
                                        type: NpmDepType.Dev,
                                    },
                                    'istanbul-smart-text-reporter': {
                                        env: {
                                            [RuntimeEnv.Node]: true,
                                        },
                                        packageType: {
                                            [PackageType.MonoPackage]: true,
                                            [PackageType.TopPackage]: true,
                                        },
                                        type: NpmDepType.Dev,
                                    },
                                    '@types/node': {
                                        env: {
                                            [RuntimeEnv.Node]: true,
                                        },
                                        packageType: {
                                            [PackageType.MonoPackage]: true,
                                            [PackageType.TopPackage]: true,
                                        },
                                        type: NpmDepType.Dev,
                                    },
                                },
                            },
                            update: {
                                doc: {
                                    sections: [
                                        `
                                            Run tests and update snapshots.
                                        `,
                                    ],
                                    examples: [
                                        {
                                            content: 'virmator test node update',
                                        },
                                    ],
                                },
                            },
                        },
                    },
                },
            },
        },
    },
    async ({
        cliInputs: {filteredArgs, usedCommands},
        runShellCommand,
        runPerPackage,
        cwd,
        configs,
        package: {packageType, monoRepoRootPath, cwdPackagePath, monoRepoPackages},
    }) => {
        const args = mri(filteredArgs);
        const {rawFileArgs, otherArgs} = filteredArgs.reduce(
            (accum, arg) => {
                const unquotedArg = stripWrappingQuotes(arg);
                if (isTestFileArg(unquotedArg)) {
                    accum.rawFileArgs.push(unquotedArg);
                } else {
                    accum.otherArgs.push(arg);
                }

                return accum;
            },
            {
                rawFileArgs: [] as string[],
                otherArgs: [] as string[],
            },
        );

        const isFootprintRun = filteredArgs.includes(footprintFlag);
        /** Filter out the virmator footprint flag so it snot passed . */
        const runnerArgs = otherArgs.filter((arg) => arg !== footprintFlag);
        const footprintDumpDir = join(
            cwdPackagePath,
            'node_modules',
            '.cache',
            'virmator',
            'footprints',
        );

        const fileArgs = rawFileArgs.map((arg) => {
            const monoRepoRelativePath = join(monoRepoRootPath, arg);
            /**
             * Handle give test file paths that are relative to the mono repo rather than the
             * current package.
             */
            if (existsSync(monoRepoRelativePath)) {
                return relative(cwdPackagePath, monoRepoRelativePath);
            } else {
                return arg;
            }
        });

        if (packageType === PackageType.MonoRoot) {
            const subCommandChain = extractTestSubCommandChain(usedCommands);

            if (!subCommandChain.length) {
                throw new VirmatorNoTraceError(
                    "Test command requires an env argument: either 'node' or 'web'.",
                );
            } else if (rawFileArgs.length) {
                const targetWorkspace = findWorkspaceForFiles({
                    fileArgs: rawFileArgs,
                    monoRepoPackages,
                    monoRepoRootPath,
                });

                if (!targetWorkspace) {
                    throw new VirmatorNoTraceError(
                        "'virmator test' could not find a single mono-repo sub-package containing the given test file path(s).",
                    );
                }

                const workspaceRelativeArgs = filteredArgs.map((arg) => {
                    const unquotedArg = stripWrappingQuotes(arg);
                    if (isTestFileArg(unquotedArg)) {
                        return quoteTestFileArg(
                            relative(targetWorkspace.fullPath, join(monoRepoRootPath, unquotedArg)),
                        );
                    }
                    return arg;
                });

                const redirectedCommand = [
                    'virmator',
                    'test',
                    ...subCommandChain,
                    ...workspaceRelativeArgs,
                ]
                    .filter(check.isTruthy)
                    .join(' ');

                await runShellCommand(interpolationSafeWindowsPath(redirectedCommand), {
                    cwd: targetWorkspace.fullPath,
                });
                return;
            } else {
                await runPerPackage(() => {
                    return [
                        'virmator',
                        'test',
                        ...subCommandChain,
                        ...otherArgs,
                    ]
                        .filter(check.isTruthy)
                        .join(' ');
                });
                return;
            }
        }

        await assertTestFileArgsMatch({
            fileArgs,
            cwd,
        });
        const quotedFileArgs = fileArgs.map(quoteTestFileArg);

        if (usedCommands.test?.subCommands.web) {
            const allFilesTestFilePath = join(cwd, 'src', 'all-files-for-code-coverage.test.ts');
            const shouldUpdateTest = usedCommands.test.subCommands.web.subCommands.update;

            try {
                const configPath =
                    args.config ||
                    relative(
                        cwd,
                        configs.test.subCommands.web.configs.webTestRunner.fullCopyToPath,
                    );
                const configArgs = args.config
                    ? []
                    : [
                          '--config',
                          args.config || interpolationSafeWindowsPath(configPath),
                      ];

                const webTestRunnerConfig = (await import(pathToFileURL(configPath).toString()))
                    .default as Partial<TestRunnerConfig>;

                const includeCoverage = usedCommands.test.subCommands.web.subCommands.coverage;
                const updateTestArgs = shouldUpdateTest ? ['--update'] : [];

                assertFootprintWithoutCoverage({
                    isFootprintRun,
                    includeCoverage: !!includeCoverage,
                });

                if (isFootprintRun) {
                    await prepareFootprintDumpDir(footprintDumpDir);
                }

                if (includeCoverage) {
                    await createTestThatImportsAllFilesForCoverage({
                        webTestRunnerConfig,
                        cwd,
                        allFilesTestFilePath,
                    });
                }

                const testCommand = [
                    'npx',
                    'web-test-runner',
                    '--color',
                    ...configArgs,
                    ...runnerArgs,
                    ...updateTestArgs,
                    includeCoverage ? '--coverage' : '',
                    ...quotedFileArgs,
                ]
                    .filter(check.isTruthy)
                    .join(' ');

                await runShellCommand(interpolationSafeWindowsPath(testCommand), {
                    env: {
                        ...process.env,
                        ...(isFootprintRun
                            ? {
                                  [footprintDirEnvVarName]: footprintDumpDir,
                              }
                            : {}),
                    },
                });
            } finally {
                await rm(allFilesTestFilePath, {
                    force: true,
                });
            }
        } else if (usedCommands.test?.subCommands.node) {
            const includeCoverage = usedCommands.test.subCommands.node.subCommands.coverage;
            const shouldUpdateSnapshots = usedCommands.test.subCommands.node.subCommands.update;

            assertFootprintWithoutCoverage({
                isFootprintRun,
                includeCoverage: !!includeCoverage,
            });

            if (isFootprintRun) {
                await prepareFootprintDumpDir(footprintDumpDir);
            }

            const coverageArgs = includeCoverage
                ? [
                      'npx',
                      'c8',
                      '--color',
                      '--config',
                      interpolationSafeWindowsPath(
                          relative(
                              cwd,
                              configs.test.subCommands.node.subCommands.coverage.configs.c8
                                  .fullCopyToPath,
                          ),
                      ),
                  ]
                : [];

            const updateSnapshotsArgs = shouldUpdateSnapshots ? ['--test-update-snapshots'] : [];

            const testFiles = quotedFileArgs.length ? quotedFileArgs : ["'src/**/*.test.ts'"];

            const testCommand = [
                ...coverageArgs,
                'npx',
                'tsx',
                '--test',
                '--experimental-test-snapshots',
                '--test-reporter',
                'spec',
                ...runnerArgs,
                ...updateSnapshotsArgs,
                ...testFiles,
            ]
                .filter(check.isTruthy)
                .join(' ');

            await runShellCommand(testCommand, {
                env: {
                    ...process.env,
                    FORCE_COLOR: '2',
                    /** One process per test file, so v8 writes one dump per test file. */
                    ...(isFootprintRun
                        ? {
                              NODE_V8_COVERAGE: footprintDumpDir,
                          }
                        : {}),
                },
            });
        } else {
            throw new VirmatorNoTraceError(
                "Test command requires an env argument: either 'node' or 'web'.",
            );
        }
    },
);

/**
 * Fails when a test file arg matches nothing, rather than letting the test runner fall back to its
 * defaults or silently run no tests.
 */
async function assertTestFileArgsMatch({
    fileArgs,
    cwd,
}: Readonly<{
    fileArgs: ReadonlyArray<string>;
    cwd: string;
}>): Promise<void> {
    const unmatchedArgs = (
        await Promise.all(
            fileArgs.map(async (fileArg) => {
                /** An exclusion pattern is not supposed to match anything itself. */
                if (fileArg.startsWith('!')) {
                    return undefined;
                }
                const matches = existsSync(join(cwd, fileArg))
                    ? [fileArg]
                    : await glob(fileArg.replaceAll('\\', '/'), {
                          cwd,
                          nodir: true,
                      });
                return matches.length ? undefined : fileArg;
            }),
        )
    ).filter(check.isTruthy);

    if (unmatchedArgs.length) {
        const quotedArgs = unmatchedArgs.map((arg) => `'${arg}'`).join(', ');
        throw new VirmatorNoTraceError(`No test files match: ${quotedArgs}`);
    }
}

/**
 * Find the single mono-repo sub-package that contains all of the given file paths. Returns
 * `undefined` if no file args were provided, if any file doesn't live within a workspace, or if the
 * files span multiple workspaces.
 */
function findWorkspaceForFiles({
    fileArgs,
    monoRepoPackages,
    monoRepoRootPath,
}: {
    fileArgs: ReadonlyArray<string>;
    monoRepoPackages: ReadonlyArray<MonoRepoPackage>;
    monoRepoRootPath: string;
}): MonoRepoPackage | undefined {
    if (!fileArgs.length || !monoRepoPackages.length) {
        return undefined;
    }

    const deepestFirst = monoRepoPackages.toSorted((a, b) => b.fullPath.length - a.fullPath.length);

    const matches = fileArgs.map((fileArg) => {
        const absoluteFilePath = join(monoRepoRootPath, fileArg);
        return deepestFirst.find((workspace) => {
            return (
                absoluteFilePath === workspace.fullPath ||
                absoluteFilePath.startsWith(workspace.fullPath + sep)
            );
        });
    });

    const first = matches[0];
    if (!first || !matches.every((match) => match?.fullPath === first.fullPath)) {
        return undefined;
    }

    return first;
}

function extractTestSubCommandChain(
    usedCommands: Parameters<typeof virmatorTestPlugin.executor>[0]['cliInputs']['usedCommands'],
): string[] {
    const webCommand = usedCommands.test?.subCommands.web;
    if (webCommand) {
        const chain = ['web'];
        if (webCommand.subCommands.coverage) {
            chain.push('coverage');
        } else if (webCommand.subCommands.update) {
            chain.push('update');
        }
        return chain;
    }
    const nodeCommand = usedCommands.test?.subCommands.node;
    if (nodeCommand) {
        const chain = ['node'];
        if (nodeCommand.subCommands.coverage) {
            chain.push('coverage');
        } else if (nodeCommand.subCommands.update) {
            chain.push('update');
        }
        return chain;
    }
    return [];
}

async function createTestThatImportsAllFilesForCoverage({
    webTestRunnerConfig,
    cwd,
    allFilesTestFilePath,
}: Readonly<{
    webTestRunnerConfig: Partial<SelectFrom<TestRunnerConfig, {coverageConfig: true}>>;
    cwd: string;
    allFilesTestFilePath: string;
}>) {
    const coverageInclude = webTestRunnerConfig.coverageConfig?.include;
    const filesToIncludeInCoverage = coverageInclude
        ? Array.isArray(coverageInclude)
            ? coverageInclude
            : [coverageInclude]
        : [];

    const ignoreList = [
        ...(webTestRunnerConfig.coverageConfig?.exclude || []),
        allFilesTestFilePath,
    ];

    const allCoverageFiles = Array.from(
        new Set(
            (
                await Promise.all(
                    filesToIncludeInCoverage.map(async (pattern) => {
                        return await glob(pattern, {
                            cwd,
                            ignore: ignoreList,
                            follow: true,
                            nocase: true,
                            nodir: true,
                        });
                    }),
                )
            )
                .flat()
                .sort(),
        ),
    );

    if (allCoverageFiles.length) {
        const importNames: string[] = [];
        const allImports = allCoverageFiles
            .map((file, index) => {
                const importName = `import${index}`;
                importNames.push(importName);
                return `import * as ${importName} from './${toPosixPath(
                    relative('src', file),
                ).replace(/\.ts$/, '')}';`;
            })
            .join('\n');
        const usedImports = importNames.map((importName) => `    ${importName},`);
        const codeToWrite = `// this file is generated by virmator for code coverage calculations in the test-web command\n${allImports}\n\n// this is just here to make sure the imports don't get removed for not being used\nconst allImports = {\n${usedImports.join(
            '\n',
        )}\n};\n`;
        await writeFile(allFilesTestFilePath, codeToWrite);
    } else {
        throw new Error('No files found for code coverage calculations.');
    }
}

export {footprintDirEnvVarName} from './footprint-dir-env-var.js';
