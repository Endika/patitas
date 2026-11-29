/** A slow test's time limit; Stryker's instrumented runs stretch it through the env. */
export const slow = (ms: number): number => ms * (Number(process.env.SLOW_TEST_FACTOR) || 1)
