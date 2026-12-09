import {describe, it} from '@augment-vir/test';
import {RuleTester} from 'eslint';
import tsEslint from 'typescript-eslint';
import rule from './prefer-select-from.lint.js';

const ruleTester = new RuleTester({
    languageOptions: {
        parser: tsEslint.parser,
    },
});

describe('prefer-select-from', () => {
    it('allows Pick that SelectFrom cannot express', () => {
        ruleTester.run('valid', rule, {
            valid: [
                {
                    name: 'generic keys',
                    code: 'export type Picked<T, K extends keyof T> = Pick<T, K>;',
                },
                {
                    name: 'keyof keys',
                    code: 'type Thing = {a: string};\nexport type Picked = Pick<Thing, keyof Thing>;',
                },
                {
                    name: 'locally declared Pick',
                    code: "type Pick<T, K> = [T, K];\nexport type Picked = Pick<string, 'a'>;",
                },
            ],
            invalid: [],
        });
    });

    it('replaces Pick with SelectFrom', () => {
        ruleTester.run('invalid', rule, {
            valid: [],
            invalid: [
                {
                    name: 'adds a new import',
                    code: "type Thing = {a: string; 'b-c': number};\nexport type Picked = Pick<Thing, 'a' | 'b-c'>;",
                    output: "import {type SelectFrom} from '@augment-vir/common';\ntype Thing = {a: string; 'b-c': number};\nexport type Picked = SelectFrom<Thing, {a: true; 'b-c': true}>;",
                    errors: [
                        {
                            messageId: 'preferSelectFrom',
                        },
                    ],
                },
                {
                    name: 'adds to an existing import',
                    code: "import {check} from '@augment-vir/assert';\nimport {type AnyObject} from '@augment-vir/common';\nexport type Picked = Pick<AnyObject, 'a'>;\nexport const value = check;",
                    output: "import {check} from '@augment-vir/assert';\nimport {type AnyObject, type SelectFrom} from '@augment-vir/common';\nexport type Picked = SelectFrom<AnyObject, {a: true}>;\nexport const value = check;",
                    errors: [
                        {
                            messageId: 'preferSelectFrom',
                        },
                    ],
                },
                {
                    name: 'adds to an existing type-only import',
                    code: "import type {AnyObject} from '@augment-vir/common';\nexport type Picked = Pick<AnyObject, 'a'>;",
                    output: "import type {AnyObject, SelectFrom} from '@augment-vir/common';\nexport type Picked = SelectFrom<AnyObject, {a: true}>;",
                    errors: [
                        {
                            messageId: 'preferSelectFrom',
                        },
                    ],
                },
                {
                    name: 'SelectFrom already imported',
                    code: "import {type SelectFrom} from '@augment-vir/common';\nexport type Picked = Pick<{a: string}, 'a'>;\nexport type Other = SelectFrom<{a: string}, {a: true}>;",
                    output: "import {type SelectFrom} from '@augment-vir/common';\nexport type Picked = SelectFrom<{a: string}, {a: true}>;\nexport type Other = SelectFrom<{a: string}, {a: true}>;",
                    errors: [
                        {
                            messageId: 'preferSelectFrom',
                        },
                    ],
                },
            ],
        });
    });
});
