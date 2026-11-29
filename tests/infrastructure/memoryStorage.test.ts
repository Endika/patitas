import { beforeEach, describe, expect, it } from 'vitest'
import { BREEDS } from '../../src/domain/breeds'
import { addMess, createCare } from '../../src/domain/care'
import { createPuppy } from '../../src/domain/puppy'
import { createWallet } from '../../src/domain/wallet'
import { createMemoryStorage } from '../../src/infrastructure/memoryStorage'
import type { GameStorage } from '../../src/infrastructure/storage'

const puppyAt = (name: string, now: number) =>
  createPuppy({ name, breedId: 'dorado', now, random: () => 0.5 })

describe('memoryStorage', () => {
  let storage: GameStorage

  beforeEach(() => {
    storage = createMemoryStorage()
  })

  it('lists puppies ordered by adoption time, however they were saved', async () => {
    const late = puppyAt('Luna', 200)
    const early = puppyAt('Kira', 100)
    await storage.savePuppy(late)
    await storage.savePuppy(early)
    expect(await storage.listPuppies()).toEqual([early, late])
  })

  it('removes a puppy and its care, and no other', async () => {
    const [gone, kept] = [puppyAt('Luna', 1), puppyAt('Kira', 2)]
    for (const puppy of [gone, kept]) {
      await storage.savePuppy(puppy)
      await storage.saveCare(puppy.id, createCare(BREEDS.dorado, 1))
    }
    await storage.removePuppy(gone.id)
    expect(await storage.listPuppies()).toEqual([kept])
    expect(await storage.loadCare(gone.id)).toBeUndefined()
    expect(await storage.loadCare(kept.id)).toBeDefined()
  })

  it('has no care, wallet or settings until they are saved', async () => {
    expect(await storage.loadCare('x')).toBeUndefined()
    expect(await storage.loadWallet()).toBeUndefined()
    expect(await storage.loadSettings()).toBeUndefined()
  })

  it('hands out copies: changing what was loaded changes nothing stored', async () => {
    const mess = { kind: 'pee', x: 0, z: 0, createdAt: 1 } as const
    await storage.saveCare('x', addMess(createCare(BREEDS.dorado, 1), mess))
    await storage.saveWallet(createWallet(1))
    await storage.saveSettings({ listen: true, explained: true })

    const care = (await storage.loadCare('x'))!
    care.messes.pop()
    care.hunger = 1
    const wallet = (await storage.loadWallet())!
    wallet.coins = 0
    wallet.paid.meal = 3
    const settings = (await storage.loadSettings())!
    settings.listen = false

    expect((await storage.loadCare('x'))!.messes).toEqual([mess])
    expect((await storage.loadCare('x'))!.hunger).toBe(0.3)
    expect(await storage.loadWallet()).toEqual(createWallet(1))
    expect(await storage.loadSettings()).toEqual({ listen: true, explained: true })
  })
})
