import {assert} from '@augment-vir/assert';
import {describe, it} from '@augment-vir/test';
import {isTestFileArg, quoteTestFileArg, stripWrappingQuotes} from './test-file-args.js';

describe(stripWrappingQuotes.name, () => {
    it('strips the single quotes cmd.exe passes through on Windows', () => {
        assert.strictEquals(
            stripWrappingQuotes("'src/**/*.test.node.ts'"),
            'src/**/*.test.node.ts',
        );
    });
    it('strips double quotes', () => {
        assert.strictEquals(stripWrappingQuotes('"src/a.test.ts"'), 'src/a.test.ts');
    });
    it('leaves unquoted, half-quoted, and mismatched args alone', () => {
        assert.deepEquals(
            [
                'src/a.test.ts',
                "'src/a.test.ts",
                'src/a.test.ts"',
                `'src/a.test.ts"`,
                "'",
                '',
            ].map(stripWrappingQuotes),
            [
                'src/a.test.ts',
                "'src/a.test.ts",
                'src/a.test.ts"',
                `'src/a.test.ts"`,
                "'",
                '',
            ],
        );
    });
});

describe(isTestFileArg.name, () => {
    it('accepts test file paths and globs', () => {
        assert.isTrue(isTestFileArg('src/**/*.test.node.ts'));
        assert.isTrue(isTestFileArg(String.raw`src\auth-client\a.test.mjs`));
    });
    it('rejects flags, directories, and still-quoted globs', () => {
        assert.isFalse(isTestFileArg('--one-browser'));
        assert.isFalse(isTestFileArg('src'));
        /** `extname` reports `.ts'` here, which is why quotes must be stripped first. */
        assert.isFalse(isTestFileArg("'src/**/*.test.node.ts'"));
    });
});

describe(quoteTestFileArg.name, () => {
    it('single-quotes globs so bash does not expand them', () => {
        assert.strictEquals(quoteTestFileArg('src/**/*.test.ts'), "'src/**/*.test.ts'");
    });
    it('uses forward slashes for Windows paths', () => {
        assert.strictEquals(
            quoteTestFileArg(String.raw`src\auth-client\a.test.ts`),
            "'src/auth-client/a.test.ts'",
        );
    });
    it('escapes single quotes', () => {
        assert.strictEquals(
            quoteTestFileArg("src/it's.test.ts"),
            String.raw`'src/it'\''s.test.ts'`,
        );
    });
});
