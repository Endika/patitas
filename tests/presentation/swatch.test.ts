import { swatch } from '@/presentation/swatch'

describe('swatch', () => {
  it('is a gradient through the breed palette in order', () => {
    expect(swatch('dorado')).toBe('linear-gradient(135deg, #cf9654, #eccf9f, #a9713a)')
  })
})
