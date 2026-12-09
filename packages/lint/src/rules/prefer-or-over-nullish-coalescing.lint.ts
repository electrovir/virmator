import {type AST, type Rule} from 'eslint';
import type {Node} from 'estree';

/**
 * Type names whose values can be falsy without being nullish or an empty string. `{}` and `Object`
 * accept every non-nullish value, including `0` and `false`.
 */
const falsyCapableTypeNames = [
    'number',
    'bigint',
    '0n',
    'false',
    '{}',
    'Object',
];

type FalsyMembers = {
    canBeEmptyString: boolean;
    canBeOtherFalsy: boolean;
};

function combineFalsyMembers(
    results: ReadonlyArray<FalsyMembers | undefined>,
): FalsyMembers | undefined {
    return results.includes(undefined)
        ? undefined
        : {
              canBeEmptyString: results.some((result) => result?.canBeEmptyString),
              canBeOtherFalsy: results.some((result) => result?.canBeOtherFalsy),
          };
}

/**
 * Which non-nullish falsy values the type at the given node can hold. `undefined` is returned when
 * the type cannot be determined, or is `any` or `unknown`.
 *
 * ESLint types `sourceCode.parserServices` as `any`, so the TypeScript program behind the
 * typescript-eslint parser is necessarily reached without types here.
 */
function getFalsyMembers({
    node,
    parserServices,
}: Readonly<{
    node: Readonly<Node>;
    parserServices: any;
}>): FalsyMembers | undefined {
    const program = parserServices?.program;
    const tsNode = parserServices?.esTreeNodeToTSNodeMap?.get(node);

    if (!program || !tsNode) {
        return undefined;
    }

    const checker = program.getTypeChecker();
    const rawType = checker.getTypeAtLocation(tsNode);
    /** Resolves generics to their constraint. An unconstrained generic becomes `unknown`. */
    const type = checker.getBaseConstraintOfType(rawType) ?? rawType;

    /**
     * `TypeFlags` values are compared through `typeToString` and the `Type` methods rather than the
     * numeric enum because TypeScript renumbers those flags between major versions.
     */
    function checkTypePart(typePart: any): FalsyMembers | undefined {
        if (typePart.isIntersection()) {
            return combineFalsyMembers(typePart.types.map(checkTypePart));
        }

        const typeName: string = checker.typeToString(typePart);

        if (typeName === 'any' || typeName === 'unknown' || typePart.isTypeParameter()) {
            return undefined;
        }

        return {
            /** A template literal type such as `${string}` can be empty. */
            canBeEmptyString: typePart.isStringLiteral()
                ? typePart.value === ''
                : typeName === 'string' || typeName.startsWith('`'),
            /** Checking the value covers numeric enum members, whose names hide their values. */
            canBeOtherFalsy: typePart.isNumberLiteral()
                ? typePart.value === 0
                : falsyCapableTypeNames.includes(typeName),
        };
    }

    return combineFalsyMembers((type.isUnion() ? type.types : [type]).map(checkTypePart));
}

const rule: Rule.RuleModule = {
    meta: {
        type: 'suggestion',
        fixable: 'code',
        hasSuggestions: true,
        docs: {
            description:
                'Require `||` instead of `??` unless the left side can hold a falsy value other than `null` or `undefined` (like `0` or `false`).',
        },
        messages: {
            preferOr:
                'Use `{{orOperator}}` instead of `{{nullishOperator}}` here: this value cannot be falsy without also being nullish.',
            preferOrForString:
                'Use `{{orOperator}}` instead of `{{nullishOperator}}` here unless an empty string must be kept rather than replaced by the fallback.',
            replaceOperator: 'Replace `{{nullishOperator}}` with `{{orOperator}}`.',
        },
        schema: [],
    },
    create(context) {
        const sourceCode = context.sourceCode;

        function check({
            node,
            leftNode,
            nullishOperator,
            orOperator,
        }: Readonly<{
            node: Rule.Node;
            leftNode: Readonly<Node>;
            nullishOperator: string;
            orOperator: string;
        }>) {
            const falsyMembers = getFalsyMembers({
                node: leftNode,
                parserServices: sourceCode.parserServices,
            });

            if (!falsyMembers || falsyMembers.canBeOtherFalsy) {
                return;
            }

            const operatorToken: AST.Token | null = sourceCode.getTokenAfter(leftNode, {
                filter(token) {
                    return token.type === 'Punctuator' && token.value === nullishOperator;
                },
            });

            function fix(fixer: Rule.RuleFixer) {
                if (!operatorToken) {
                    return null;
                }

                const replaceFix = fixer.replaceText(operatorToken, orOperator);
                const tokenBefore = sourceCode.getTokenBefore(node);
                const tokenAfter = sourceCode.getTokenAfter(node);

                /**
                 * `??` cannot be mixed with `||` without parentheses, so the new `||` must be
                 * wrapped when its parent `??` stays. The reverse (a `??` child staying under a
                 * fixed parent) cannot happen: the parent's left type always includes the child's
                 * left type.
                 */
                return node.parent?.type === 'LogicalExpression' &&
                    node.parent.operator === '??' &&
                    !(tokenBefore?.value === '(' && tokenAfter?.value === ')')
                    ? [
                          replaceFix,
                          fixer.insertTextBefore(node, '('),
                          fixer.insertTextAfter(node, ')'),
                      ]
                    : replaceFix;
            }

            const data = {
                nullishOperator,
                orOperator,
            };

            /**
             * Swapping the operator on a value that can be an empty string changes behavior, so it
             * is offered as a suggestion for a person to accept rather than applied by `--fix`.
             */
            context.report(
                falsyMembers.canBeEmptyString
                    ? {
                          node,
                          messageId: 'preferOrForString',
                          data,
                          suggest: [
                              {
                                  messageId: 'replaceOperator',
                                  data,
                                  fix,
                              },
                          ],
                      }
                    : {
                          node,
                          messageId: 'preferOr',
                          data,
                          fix,
                      },
            );
        }

        return {
            LogicalExpression(node) {
                if (node.operator !== '??') {
                    return;
                }
                check({
                    node,
                    leftNode: node.left,
                    nullishOperator: '??',
                    orOperator: '||',
                });
            },
            AssignmentExpression(node) {
                if (node.operator !== '??=') {
                    return;
                }
                check({
                    node,
                    leftNode: node.left,
                    nullishOperator: '??=',
                    orOperator: '||=',
                });
            },
        };
    },
};

export default rule;
