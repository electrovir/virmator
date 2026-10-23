import {type Rule} from 'eslint';
import type {BinaryExpression, Expression, MemberExpression, PrivateIdentifier} from 'estree';

const equalityOperators: ReadonlyArray<BinaryExpression['operator']> = [
    '===',
    '==',
    '!==',
    '!=',
];

function isTypeof(node: Readonly<Expression | PrivateIdentifier>) {
    return node.type === 'UnaryExpression' && node.operator === 'typeof';
}

function isObjectLiteral(node: Readonly<Expression | PrivateIdentifier>) {
    return node.type === 'Literal' && node.value === 'object';
}

const rule: Rule.RuleModule = {
    meta: {
        type: 'suggestion',
        messages: {
            noCheckIsObject:
                'Do not use `check.isObject`. Define the expected shape with `defineShape` and validate it with object-shape-tester (e.g. `checkValidShape`) instead.',
            noTypeofObject:
                "Do not compare `typeof` to `'object'`. Define the expected shape with `defineShape` and validate it with object-shape-tester (e.g. `checkValidShape`) instead.",
        },
        schema: [],
    },
    create(context) {
        return {
            BinaryExpression(node: BinaryExpression & Rule.NodeParentExtension) {
                if (!equalityOperators.includes(node.operator)) {
                    return;
                }

                const isTypeofObject =
                    (isTypeof(node.left) && isObjectLiteral(node.right)) ||
                    (isObjectLiteral(node.left) && isTypeof(node.right));

                if (!isTypeofObject) {
                    return;
                }

                context.report({
                    node,
                    messageId: 'noTypeofObject',
                });
            },
            MemberExpression(node: MemberExpression & Rule.NodeParentExtension) {
                const isCheckObject =
                    node.object.type === 'Identifier' && node.object.name === 'check';
                const isIsObjectProperty =
                    (!node.computed &&
                        node.property.type === 'Identifier' &&
                        node.property.name === 'isObject') ||
                    (node.computed &&
                        node.property.type === 'Literal' &&
                        node.property.value === 'isObject');

                if (!isCheckObject || !isIsObjectProperty) {
                    return;
                }

                context.report({
                    node,
                    messageId: 'noCheckIsObject',
                });
            },
        };
    },
};

export default rule;
