import { act, renderHook } from '@testing-library/react'
import { useFleeting } from '@/presentation/useFleeting'

describe('useFleeting', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const show = (initial: string | null) =>
    renderHook(({ value }) => useFleeting(value, 1000), { initialProps: { value: initial } })

  it('shows a value for the time given, then nothing', () => {
    const { result } = show('hola')
    expect(result.current).toBe('hola')
    act(() => void vi.advanceTimersByTime(999))
    expect(result.current).toBe('hola')
    act(() => void vi.advanceTimersByTime(1))
    expect(result.current).toBeNull()
  })

  it('shows the same value again after another one or none in between', () => {
    const { result, rerender } = show('hola')
    act(() => void vi.advanceTimersByTime(1000))
    rerender({ value: null })
    rerender({ value: 'hola' })
    expect(result.current).toBe('hola')
  })

  it('does not let the timer of a value it dropped hide the same value when it returns', () => {
    const { result, rerender } = show('a')
    act(() => void vi.advanceTimersByTime(500))
    rerender({ value: 'b' })
    act(() => void vi.advanceTimersByTime(300))
    rerender({ value: 'a' })
    act(() => void vi.advanceTimersByTime(400))
    expect(result.current).toBe('a')
  })
})
