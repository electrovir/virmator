import {describe, it} from '@augment-vir/test';
import {RuleTester} from 'eslint';
import rule from './no-check-is-object.lint.js';

const ruleTester = new RuleTester();

describe('no-check-is-object', () => {
    it('passes valid cases and catches invalid cases', () => {
        ruleTester.run('no-check-is-object', rule, {
            valid: [
                {
                    name: 'other check guards',
                    code: 'check.isString(value);',
                },
                {
                    name: 'isObject on a different object',
                    code: 'other.isObject(value);',
                },
                {
                    name: 'object-shape-tester validation',
                    code: 'checkValidShape(value, myShape);',
                },
                {
                    name: 'typeof compared to another type',
                    code: "if (typeof value === 'string') {}",
                },
                {
                    name: "'object' compared without typeof",
                    code: "if (value === 'object') {}",
                },
            ],
            invalid: [
                {
                    name: 'called directly',
                    code: 'if (check.isObject(value)) {}',
                    errors: [
                        {
                            messageId: 'noCheckIsObject',
                        },
                    ],
                },
                {
                    name: 'passed as a callback',
                    code: 'values.filter(check.isObject);',
                    errors: [
                        {
                            messageId: 'noCheckIsObject',
                        },
                    ],
                },
                {
                    name: 'computed string access',
                    code: "check['isObject'](value);",
                    errors: [
                        {
                            messageId: 'noCheckIsObject',
                        },
                    ],
                },
                {
                    name: 'typeof strict equality',
                    code: "if (typeof value === 'object') {}",
                    errors: [
                        {
                            messageId: 'noTypeofObject',
                        },
                    ],
                },
                {
                    name: 'typeof strict inequality',
                    code: "if (typeof value !== 'object') {}",
                    errors: [
                        {
                            messageId: 'noTypeofObject',
                        },
                    ],
                },
                {
                    name: 'typeof loose equality',
                    code: "if (typeof value == 'object') {}",
                    errors: [
                        {
                            messageId: 'noTypeofObject',
                        },
                    ],
                },
                {
                    name: 'typeof literal on the left',
                    code: "if ('object' === typeof value) {}",
                    errors: [
                        {
                            messageId: 'noTypeofObject',
                        },
                    ],
                },
            ],
        });
    });
});
