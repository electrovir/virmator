import {type Rule, type Scope} from 'eslint';
import type {ImportDeclaration} from 'estree';
import {getTypeAtNode} from '../util/type-at-node.js';

/**
 * Shapes of the typescript-eslint AST nodes this rule reads. `estree` does not describe TypeScript
 * type nodes.
 */
type TypeNode = {
    type: string;
    literal?: {
        type: string;
        value?: unknown;
        raw?: string;
    };
    types?: TypeNode[];
};

const identifierRegExp = /^[A-Za-z_$][\w$]*$/;

/**
 * Converts `Pick`'s keys argument into `SelectFrom` selection entries, or `undefined` when the keys
 * are not all string or number literals (such as a generic `K` or `keyof X`), which `SelectFrom`
 * cannot express without knowing the keys.
 */
function toSelectionEntries(keysNode: Readonly<TypeNode>): string[] | undefined {
    const keyNodes = keysNode.type === 'TSUnionType' ? keysNode.types || [] : [keysNode];

    const entries = keyNodes.map((keyNode) => {
        const literal = keyNode.type === 'TSLiteralType' ? keyNode.literal : undefined;
        if (literal?.type !== 'Literal') {
            return undefined;
        } else if (typeof literal.value === 'string') {
            return identifierRegExp.test(literal.value) ? literal.value : literal.raw;
        } else if (typeof literal.value === 'number') {
            return literal.raw;
        } else {
            return undefined;
        }
    });

    return entries.every((entry) => entry != undefined) ? entries : undefined;
}

function findVariable(scope: Readonly<Scope.Scope>, name: string): Scope.Variable | undefined {
    return (
        scope.set.get(name) ||
        (scope.upper ? findVariable(scope.upper, name) : undefined) ||
        undefined
    );
}

const rule: Rule.RuleModule = {
    meta: {
        type: 'suggestion',
        fixable: 'code',
        docs: {
            description:
                'Require `SelectFrom` from `@augment-vir/common` instead of `Pick` when picking literal keys.',
        },
        messages: {
            preferSelectFrom: 'Use `SelectFrom` from `@augment-vir/common` instead of `Pick`.',
        },
        schema: [],
    },
    create(context) {
        const sourceCode = context.sourceCode;

        return {
            TSTypeReference(node: Rule.Node) {
                const tsNode = node as unknown as {
                    typeName: {type: string; name?: string};
                    typeArguments?: {params: Rule.Node[]};
                };

                if (tsNode.typeName.type !== 'Identifier' || tsNode.typeName.name !== 'Pick') {
                    return;
                }

                const scope = sourceCode.getScope(node);

                /** A locally declared or imported `Pick` is not the built-in one. */
                if (findVariable(scope, 'Pick')?.defs.length) {
                    return;
                }

                const [
                    fullTypeNode,
                    keysNode,
                ] = tsNode.typeArguments?.params || [];

                if (!fullTypeNode || !keysNode) {
                    return;
                }

                const selectionEntries = toSelectionEntries(keysNode as unknown as TypeNode);

                /**
                 * `Pick` keeps a union's shared keys in one object type while `SelectFrom`
                 * distributes over each member, so replacing it there changes the type: an object
                 * built with a wide discriminant fits the `Pick` but none of the distributed
                 * members.
                 */
                if (
                    !selectionEntries ||
                    getTypeAtNode({
                        node: fullTypeNode,
                        parserServices: sourceCode.parserServices,
                    })?.type.isUnion()
                ) {
                    return;
                }

                const replacement = `SelectFrom<${sourceCode.getText(fullTypeNode)}, {${selectionEntries
                    .map((entry) => `${entry}: true`)
                    .join('; ')}}>`;
                const isSelectFromInScope = !!findVariable(scope, 'SelectFrom')?.defs.length;
                const program = sourceCode.ast;
                const imports = program.body.filter((statement): statement is ImportDeclaration => {
                    return statement.type === 'ImportDeclaration';
                });
                const commonImport = imports.find((importNode) => {
                    return (
                        importNode.source.value === '@augment-vir/common' &&
                        importNode.specifiers.every(
                            (specifier) => specifier.type === 'ImportSpecifier',
                        )
                    );
                });
                const lastCommonSpecifier = commonImport?.specifiers.at(-1);

                context.report({
                    node,
                    messageId: 'preferSelectFrom',
                    fix(fixer) {
                        const replaceFix = fixer.replaceText(node, replacement);

                        if (isSelectFromInScope) {
                            return replaceFix;
                        } else if (commonImport && lastCommonSpecifier) {
                            const isTypeOnlyImport =
                                (commonImport as unknown as {importKind?: string}).importKind ===
                                'type';

                            return [
                                replaceFix,
                                fixer.insertTextAfter(
                                    lastCommonSpecifier,
                                    isTypeOnlyImport ? ', SelectFrom' : ', type SelectFrom',
                                ),
                            ];
                        } else {
                            const importText =
                                "import {type SelectFrom} from '@augment-vir/common';\n";
                            const firstImport = imports[0];

                            return [
                                replaceFix,
                                firstImport
                                    ? fixer.insertTextBefore(firstImport, importText)
                                    : fixer.insertTextBeforeRange(
                                          [
                                              0,
                                              0,
                                          ],
                                          importText,
                                      ),
                            ];
                        }
                    },
                });
            },
        };
    },
};

export default rule;
