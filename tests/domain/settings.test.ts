import { expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@/domain/settings'

it('starts with the microphone off and the sound unexplained', () => {
  expect(DEFAULT_SETTINGS).toEqual({ listen: false, explained: false })
})
