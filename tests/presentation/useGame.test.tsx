import { act, renderHook, waitFor } from '@testing-library/react'
import { adoptPuppy } from '@/application/adoption'
import { createWallet } from '@/domain/wallet'
import { createMemoryStorage } from '@/infrastructure/memoryStorage'
import type { GameStorage } from '@/infrastructure/storage'
import { useGame } from '@/presentation/useGame'
import { savingStorage } from './fakeStage'

const DAY = new Date(2026, 0, 1, 12).getTime()
const NEXT_DAY = DAY + 24 * 3600 * 1000

const adopt = (storage: GameStorage, name: string) =>
  adoptPuppy(storage, { name, breedId: 'shiba' }, { now: () => DAY, random: () => 0.5 })

async function loaded(storage: GameStorage, now = () => DAY) {
  const open = async () => storage
  const hook = renderHook((props: { now: () => number }) => useGame(open, props.now), {
    initialProps: { now },
  })
  await waitFor(() => expect(hook.result.current.state).not.toBeNull())
  return hook
}

describe('useGame', () => {
  it('ignores a storage that opens after another one has taken its place', async () => {
    let openFirst: (s: GameStorage) => void = () => {}
    const first = new Promise<GameStorage>((resolve) => (openFirst = resolve))
    const second = createMemoryStorage()
    const { result, rerender } = renderHook(
      (props: { open: () => Promise<GameStorage> }) => useGame(props.open),
      { initialProps: { open: () => first } },
    )
    rerender({ open: async () => second })
    await waitFor(() => expect(result.current.state?.persistent).toBe(false))

    const late = savingStorage()
    await adopt(late, 'Kuma')
    await act(async () => openFirst(late))

    expect(result.current.state?.persistent).toBe(false)
    expect(result.current.state?.puppies).toEqual([])
  })

  it('tells a room that is full from a storage that fails', async () => {
    const storage = savingStorage()
    const { result } = await loaded(storage)
    const ids = [(await adopt(storage, 'A')).puppy.id, (await adopt(storage, 'B')).puppy.id]
    await act(async () => void (await storage.saveRoom({ inRoom: ids })))
    await expect(result.current.enter('third')).resolves.toBe(false)

    await storage.saveRoom({ inRoom: [] })
    vi.spyOn(storage, 'saveRoom').mockRejectedValue(new Error('disk'))
    await expect(result.current.enter('third')).rejects.toThrow('disk')
  })

  it('buys only what the coins reach, and saves the change', async () => {
    const storage = savingStorage()
    const { result } = await loaded(storage)
    let bought = false
    act(() => void (bought = result.current.buy('plush')))
    expect(bought).toBe(false)
    expect(result.current.state?.wallet.coins).toBe(50)

    act(() => void (bought = result.current.buy('premium')))
    expect(bought).toBe(true)
    expect(result.current.state?.wallet.coins).toBe(35)
    await waitFor(async () => expect((await storage.loadWallet())?.coins).toBe(35))
  })

  it('pays a deed by the day it is done, as `now` says at that moment', async () => {
    const storage = savingStorage()
    await storage.saveWallet({ ...createWallet(DAY), earned: 15, paid: { meal: 3 } })
    const { result, rerender } = await loaded(storage)
    let gained = -1
    act(() => void (gained = result.current.earn('meal')))
    expect(gained).toBe(0)

    rerender({ now: () => NEXT_DAY })
    await act(async () => {})
    act(() => void (gained = result.current.earn('meal')))
    expect(gained).toBe(5)
  })

  it('leaves the puppies as they are when it is taught one it does not have', async () => {
    const storage = savingStorage()
    await adopt(storage, 'Kuma')
    const { result } = await loaded(storage)
    await act(async () => void (await result.current.teach('nobody', 'sit')))

    expect(result.current.state?.puppies.map((p) => p.tricks)).toEqual([undefined])
  })

  it('buys nothing and keeps quiet about settings before the storage has loaded', () => {
    const open = async () => savingStorage()
    const { result } = renderHook(() => useGame(open))
    expect(() => result.current.settle({ listen: true })).not.toThrow()
    expect(result.current.buy('premium')).toBe(false)
  })
})
