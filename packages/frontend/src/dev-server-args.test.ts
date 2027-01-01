import {assert} from '@augment-vir/assert';
import {describe, it} from '@augment-vir/test';
import {getDevServerArgs} from './dev-server-args.js';

describe(getDevServerArgs.name, () => {
    it('bypasses the process lock by default', () => {
        assert.deepEquals(getDevServerArgs({}, []), [
            '--force',
            '--bypass-lock',
        ]);
    });

    [
        false,
        true,
    ].forEach((enableProcessLock) => {
        const config = {
            server: {
                enableProcessLock,
            },
        };

        it(`respects enableProcessLock set to ${enableProcessLock}`, () => {
            assert.deepEquals(
                getDevServerArgs(config, []),
                enableProcessLock
                    ? ['--force']
                    : [
                          '--force',
                          '--bypass-lock',
                      ],
            );
        });
        it(`passes an explicit bypass once with enableProcessLock set to ${enableProcessLock}`, () => {
            assert.deepEquals(getDevServerArgs(config, ['--bypass-lock']), [
                '--force',
                '--bypass-lock',
            ]);
        });
    });
});
