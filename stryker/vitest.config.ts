import { configDefaults, defineConfig, mergeConfig } from 'vitest/config'
import base from '../vitest.config'

// The routine and furniture sweeps drive thousands of frames or layouts per case: under Stryker they cover
// every mutant and would run for each one. The motion and layout modules are pinned by their own tests instead.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      testTimeout: 120_000,
      hookTimeout: 120_000,
      env: { SLOW_TEST_FACTOR: '10' },
      exclude: [
        ...configDefaults.exclude,
        'tests/engine/motion/routineSweep.test.ts',
        'tests/engine/room/furnitureSweep.test.ts',
      ],
    },
  }),
)
