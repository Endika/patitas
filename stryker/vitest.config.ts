import { defineConfig, mergeConfig } from 'vitest/config'
import base from '../vitest.config'

export default mergeConfig(
  base,
  defineConfig({
    test: { testTimeout: 120_000, hookTimeout: 120_000, env: { SLOW_TEST_FACTOR: '10' } },
  }),
)
