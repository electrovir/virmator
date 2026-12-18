import {describe, it} from '@augment-vir/test';
import {RuleTester} from 'eslint';
import {join, resolve} from 'node:path';
import tsEslint from 'typescript-eslint';
import rule from './prefer-or-over-nullish-coalescing.lint.js';

const typeAwareRepoDir = resolve(import.meta.dirname, '..', '..', 'test-files', 'type-aware-repo');

const ruleTester = new RuleTester({
    languageOptions: {
        parser: tsEslint.parser,
        parserOptions: {
            project: './tsconfig.json',
            tsconfigRootDir: typeAwareRepoDir,
            /**
             * Typescript-eslint switches to a single-run program when `CI=true`. That program reads
             * the files on disk and ignores each test case's in-memory code.
             */
            disallowAutomaticSingleRunInference: true,
        },
    },
});

const filename = join(typeAwareRepoDir, 'src', 'file.ts');

describe('prefer-or-over-nullish-coalescing', () => {
    it('allows ?? when the value can be falsy without being nullish', () => {
        ruleTester.run('valid', rule, {
            valid: [
                {
                    name: 'number',
                    filename,
                    code: 'export function get(value: number | undefined) {\n    return value ?? 1;\n}',
                },
                {
                    name: 'boolean',
                    filename,
                    code: 'export function get(value: boolean | undefined) {\n    return value ?? true;\n}',
                },
                {
                    name: 'numeric enum',
                    filename,
                    code: 'enum Level {\n    Low,\n    High,\n}\nexport function get(value: Level | undefined) {\n    return value ?? Level.High;\n}',
                },
                {
                    name: 'zero bigint literal',
                    filename,
                    code: 'export function get(value: 0n | undefined) {\n    return value ?? 1n;\n}',
                },
                {
                    name: 'branded number',
                    filename,
                    code: "export function get(value: (number & {brand: 'id'}) | undefined) {\n    return value ?? 1;\n}",
                },
                {
                    name: 'unknown',
                    filename,
                    code: 'export function get(value: unknown) {\n    return value ?? 1;\n}',
                },
                {
                    name: 'unconstrained generic',
                    filename,
                    code: 'export function get<T>(value: T) {\n    return value ?? 1;\n}',
                },
                {
                    name: 'number assignment',
                    filename,
                    code: 'export function get(value: {count?: number}) {\n    value.count ??= 1;\n}',
                },
            ],
            invalid: [],
        });
    });

    it('autofixes when no falsy value besides nullish is possible', () => {
        ruleTester.run('invalid', rule, {
            valid: [],
            invalid: [
                {
                    name: 'object',
                    filename,
                    code: 'export function get(value: {a: number} | null) {\n    return value ?? {a: 0};\n}',
                    output: 'export function get(value: {a: number} | null) {\n    return value || {a: 0};\n}',
                    errors: [
                        {
                            messageId: 'preferOr',
                        },
                    ],
                },
                {
                    name: 'nonzero number literal',
                    filename,
                    code: 'export function get(value: 1 | 2 | undefined) {\n    return value ?? 3;\n}',
                    output: 'export function get(value: 1 | 2 | undefined) {\n    return value || 3;\n}',
                    errors: [
                        {
                            messageId: 'preferOr',
                        },
                    ],
                },
                {
                    name: 'non-empty string literals',
                    filename,
                    code: "export function get(value: 'a' | 'b' | undefined) {\n    return value ?? 'a';\n}",
                    output: "export function get(value: 'a' | 'b' | undefined) {\n    return value || 'a';\n}",
                    errors: [
                        {
                            messageId: 'preferOr',
                        },
                    ],
                },
                {
                    name: 'assignment',
                    filename,
                    code: 'export function get(value: {list?: string[]}) {\n    value.list ??= [];\n}',
                    output: 'export function get(value: {list?: string[]}) {\n    value.list ||= [];\n}',
                    errors: [
                        {
                            messageId: 'preferOr',
                        },
                    ],
                },
                {
                    name: 'inner of a kept ?? chain gets wrapped',
                    filename,
                    code: 'export function get(first: string[] | undefined, second: number | undefined) {\n    return first ?? second ?? 0;\n}',
                    output: 'export function get(first: string[] | undefined, second: number | undefined) {\n    return (first || second) ?? 0;\n}',
                    errors: [
                        {
                            messageId: 'preferOr',
                        },
                    ],
                },
            ],
        });
    });

    it('only suggests || when the value can be an empty string', () => {
        function stringCase({
            name,
            code,
            suggestion,
        }: Readonly<{
            name: string;
            code: string;
            suggestion: string;
        }>) {
            return {
                name,
                filename,
                code,
                errors: [
                    {
                        messageId: 'preferOrForString',
                        suggestions: [
                            {
                                messageId: 'replaceOperator',
                                output: suggestion,
                            },
                        ],
                    },
                ],
            };
        }

        ruleTester.run('invalid', rule, {
            valid: [],
            invalid: [
                stringCase({
                    name: 'string',
                    code: "export function get(value: string | undefined) {\n    return value ?? 'default';\n}",
                    suggestion:
                        "export function get(value: string | undefined) {\n    return value || 'default';\n}",
                }),
                stringCase({
                    name: 'constrained generic',
                    code: "export function get<T extends string>(value: T | undefined) {\n    return value ?? 'default';\n}",
                    suggestion:
                        "export function get<T extends string>(value: T | undefined) {\n    return value || 'default';\n}",
                }),
                stringCase({
                    name: 'empty string enum member',
                    code: "enum Suffix {\n    None = '',\n    Dot = '.',\n}\nexport function get(value: Suffix | undefined) {\n    return value ?? Suffix.Dot;\n}",
                    suggestion:
                        "enum Suffix {\n    None = '',\n    Dot = '.',\n}\nexport function get(value: Suffix | undefined) {\n    return value || Suffix.Dot;\n}",
                }),
                stringCase({
                    name: 'template literal type',
                    code: "export function get(value: `${string}` | undefined) {\n    return value ?? 'default';\n}",
                    suggestion:
                        "export function get(value: `${string}` | undefined) {\n    return value || 'default';\n}",
                }),
                stringCase({
                    name: 'string assignment',
                    code: "export function get(value: {name?: string}) {\n    value.name ??= 'default';\n}",
                    suggestion:
                        "export function get(value: {name?: string}) {\n    value.name ||= 'default';\n}",
                }),
            ],
        });
    });
});
