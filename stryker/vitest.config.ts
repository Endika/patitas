import { configDefaults, defineConfig, mergeConfig } from 'vitest/config'
import base from '../vitest.config'

// The routine sweep drives thousands of frames per case: under Stryker it covers every motion
// mutant and would run for each one. The motion modules are pinned by their own tests instead.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      testTimeout: 120_000,
      hookTimeout: 120_000,
      env: { SLOW_TEST_FACTOR: '10' },
      exclude: [...configDefaults.exclude, 'tests/engine/motion/routineSweep.test.ts'],
    },
  }),
)
