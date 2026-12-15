import type {Node} from 'estree';

/**
 * The TypeScript type checker and the type at the given node, or `undefined` when the
 * typescript-eslint parser is not providing type information.
 *
 * ESLint types `sourceCode.parserServices` as `any`, so the TypeScript program behind the
 * typescript-eslint parser is necessarily reached without types here.
 */
export function getTypeAtNode({
    node,
    parserServices,
}: Readonly<{
    node: Readonly<Node>;
    parserServices: any;
}>) {
    const program = parserServices?.program;
    const tsNode = parserServices?.esTreeNodeToTSNodeMap?.get(node);

    if (!program || !tsNode) {
        return undefined;
    }

    const checker = program.getTypeChecker();

    return {
        checker,
        type: checker.getTypeAtLocation(tsNode),
    };
}
