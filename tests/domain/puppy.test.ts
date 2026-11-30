import { describe, expect, it } from 'vitest'
import type { Persona } from '@/domain/breeds'
import {
  createPuppy,
  InvalidPuppyName,
  knows,
  teach,
  traits,
  wear,
  withPersonaDefaults,
} from '@/domain/puppy'

const make = (name: string, random: () => number = () => 0.5) =>
  createPuppy({ name, breedId: 'beagle', now: 1000, random })

describe('createPuppy', () => {
  it('rejects names of 21 graphemes and accepts 20 made of emojis', () => {
    expect(() => make('a'.repeat(21))).toThrow(InvalidPuppyName)
    expect(() => make('🐶'.repeat(21))).toThrow(InvalidPuppyName)
    expect(make('🐶'.repeat(20)).name).toBe('🐶'.repeat(20))
    expect(make('👨‍👩‍👧'.repeat(20)).name).toBe('👨‍👩‍👧'.repeat(20))
  })

  it('rejects empty and blank names', () => {
    expect(() => make('')).toThrow(InvalidPuppyName)
    expect(() => make('   ')).toThrow(InvalidPuppyName)
    expect(() => make('')).toThrow(
      expect.objectContaining({
        name: 'InvalidPuppyName',
        message: 'Puppy name must have 1 to 20 characters',
      }),
    )
  })
})

describe('withPersonaDefaults', () => {
  it.each([
    ['bath', 0.3643146],
    ['social', 0.7585532],
  ] as const)('fills in only %s when it is the one missing', (missing, derived) => {
    const puppy = { ...make('Luna'), id: 'a' }
    const { [missing]: _missing, ...persona } = puppy.persona
    const filled = withPersonaDefaults({ ...puppy, persona: persona as Persona })
    expect(filled.persona[missing]).toBeCloseTo(derived, 5)
    expect({ ...filled.persona, [missing]: 0 }).toEqual({ ...puppy.persona, [missing]: 0 })
  })

  it('leaves a puppy that has them as it is', () => {
    const puppy = make('Luna')
    expect(withPersonaDefaults(puppy)).toBe(puppy)
  })
})

describe('traits', () => {
  const persona = (p: Partial<Persona>): Persona => ({
    energy: 0.5,
    cuddly: 0.5,
    curious: 0.5,
    bath: 0.5,
    social: 0.5,
    ...p,
  })

  it('names only the marked traits, high or low, the most marked first', () => {
    expect(traits(persona({}))).toEqual([])
    expect(traits(persona({ energy: 0.7, bath: 0.3 }))).toEqual([])
    expect(traits(persona({ energy: 0.75, bath: 0.05, cuddly: 0.2 }))).toEqual([
      'Odia el baño',
      'Independiente',
      'Juguetón',
    ])
    expect(traits(persona({ curious: 0.9, social: 0.1 }))).toEqual(['Curioso', 'Va a su aire'])
    expect(traits(persona({ social: 0.9 }))).toEqual(['Sociable'])
    expect(traits(persona({ energy: 0.1, cuddly: 0.95, curious: 0.2 }))).toEqual([
      'Mimoso',
      'Tranquilo',
      'Prudente',
    ])
  })

  it('names three at most', () => {
    const all = persona({ energy: 1, cuddly: 0, curious: 0.95, bath: 1, social: 0.1 })
    expect(traits(all)).toEqual(['Juguetón', 'Independiente', 'Le encanta el baño'])
  })
})

describe('teach', () => {
  const puppy = createPuppy({ name: 'Kuma', breedId: 'shiba', now: 1, random: () => 0.5 })

  it('never knows a trick more than fully', () => {
    let p = puppy
    for (let i = 0; i < 6; i++) p = teach(p, 'belly')
    expect(knows(p, 'belly')).toBe(1)
  })
})

describe('wear', () => {
  const puppy = createPuppy({ name: 'Kuma', breedId: 'shiba', now: 1, random: () => 0.5 })

  it('puts a collar on and takes it off again', () => {
    const red = wear(puppy, 'red')
    expect(red.collar).toBe('red')
    expect(wear(red, 'gold').collar).toBe('gold')
    expect('collar' in wear(red, null)).toBe(false)
  })
})
