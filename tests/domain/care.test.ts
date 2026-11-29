import { describe, expect, it } from 'vitest'
import { BREEDS } from '../../src/domain/breeds'
import {
  addMess,
  BLADDER_PER_HOUR,
  catchUp,
  cheer,
  cleanMess,
  eatTreat,
  TREAT_HAPPY,
  TREAT_WEIGHT_KG,
  comeBack,
  getHungry,
  settle,
  createCare,
  fillBladder,
  messKind,
  MESS_CAP,
  relieve,
  sulk,
  withCareDefaults,
  dry,
  dull,
  ENERGY_MOVE_LOSS_PER_HOUR,
  exercise,
  feed,
  ENERGY_FOOD,
  MEAL_WEIGHT_KG,
  PREMIUM_SHINE,
  savour,
  groom,
  health,
  isNight,
  rest,
  soil,
  tire,
  wash,
  weightStatus,
  type Care,
  type Mess,
} from '../../src/domain/care'

const at = (d: number, h: number, min = 0) => new Date(2026, 9, d, h, min).getTime()
const HOUR = 3_600_000
const breed = BREEDS.shiba

const inUnit = (care: Care) =>
  [care.hunger, care.cleanliness, care.energy, care.happiness, care.wet].every(
    (value) => value >= 0 && value <= 1,
  )

describe('breed weight ranges', () => {
  it('uses the agreed ranges', () => {
    expect(BREEDS.dorado.weightKg).toEqual({ min: 9, max: 13 })
    expect(BREEDS.shiba.weightKg).toEqual({ min: 3.5, max: 5 })
    expect(BREEDS.beagle.weightKg).toEqual({ min: 4, max: 6.5 })
  })
})

describe('createCare', () => {
  it('starts at the centre of the weight range, fed and clean', () => {
    expect(createCare(breed, 42)).toEqual({
      hunger: 0.3,
      cleanliness: 1,
      energy: 0.8,
      happiness: 0.5,
      weightKg: 4.25,
      wet: 0,
      lastSeen: 42,
      bladder: 0,
      messes: [],
      gloom: 0,
      shine: 0,
    })
  })
})

describe('isNight', () => {
  it('is night from 20:00 to 8:00 local', () => {
    expect(isNight(at(1, 19, 59))).toBe(false)
    expect(isNight(at(1, 20, 0))).toBe(true)
    expect(isNight(at(1, 7, 59))).toBe(true)
    expect(isNight(at(1, 8, 0))).toBe(false)
  })
})

describe('catchUp', () => {
  const start = at(1, 12)

  it.each([3, 30])('never leaves the puppy needing care after %i days away', (days) => {
    for (const b of Object.values(BREEDS)) {
      const care = catchUp(createCare(b, start), b, start + days * 24 * HOUR)
      expect(care.hunger).toBeLessThanOrEqual(0.85)
      expect(care.cleanliness).toBeGreaterThanOrEqual(0.45)
      expect(health(care, b)).not.toBe('Necesita cuidados')
      expect(inUnit(care)).toBe(true)
    }
  })

  it('gets hungry but not starving over 3 days', () => {
    const care = catchUp(createCare(breed, start), breed, start + 72 * HOUR)
    expect(care.hunger).toBeGreaterThanOrEqual(0.7)
    expect(care.lastSeen).toBe(start + 72 * HOUR)
  })

  it('applies the hourly rates over a short absence', () => {
    const care = catchUp(createCare(breed, start), breed, start + HOUR)
    expect(care.hunger).toBeCloseTo(0.42)
    expect(care.cleanliness).toBeCloseTo(0.98)
    expect(care.energy).toBeCloseTo(1)
    expect(care.happiness).toBeCloseTo(0.5)
  })

  it('drifts happiness toward one half and dries the coat', () => {
    const base = { ...createCare(breed, start), happiness: 1, wet: 1 }
    const care = catchUp(base, breed, start + 2 * HOUR)
    expect(care.happiness).toBeCloseTo(0.9)
    expect(care.wet).toBe(0)
    const sad = catchUp({ ...base, happiness: 0 }, breed, start + 2 * HOUR)
    expect(sad.happiness).toBeCloseTo(0.1)
  })

  it('applies the rates only for the minutes it was away', () => {
    const base = { ...createCare(breed, start), energy: 0.1, wet: 1 }
    const care = catchUp(base, breed, start + 2 * 60_000)
    expect(care.energy).toBeCloseTo(0.1 + 0.25 / 30)
    expect(care.wet).toBeCloseTo(0.8)
    expect(care.bladder).toBeCloseTo(BLADDER_PER_HOUR / 30)
  })

  it('does not improve a need that was already past its cap', () => {
    const base = { ...createCare(breed, start), hunger: 0.95, cleanliness: 0.2 }
    const care = catchUp(base, breed, start + 10 * HOUR)
    expect(care.hunger).toBe(0.95)
    expect(care.cleanliness).toBe(0.2)
  })

  it('only moves lastSeen when it is in the future', () => {
    const base = createCare(breed, start + 5 * HOUR)
    const care = catchUp(base, breed, start)
    expect(care).toEqual({ ...base, lastSeen: start })
    expect(inUnit(care)).toBe(true)
    const heavy = { ...createCare(breed, start), weightKg: 99 }
    expect(catchUp(heavy, breed, start)).toEqual(heavy)
  })
})

describe('weightStatus', () => {
  const withWeight = (weightKg: number) => ({ ...createCare(breed, 0), weightKg })

  it('is on the edges of the range inclusive', () => {
    expect(weightStatus(withWeight(3.49), breed)).toBe('Un poco flaco')
    expect(weightStatus(withWeight(3.5), breed)).toBe('En su peso')
    expect(weightStatus(withWeight(5), breed)).toBe('En su peso')
    expect(weightStatus(withWeight(5.01), breed)).toBe('Un poco gordito')
  })
})

describe('health', () => {
  const base = { ...createCare(breed, 0), hunger: 0.2, cleanliness: 0.9, happiness: 0.8 }
  const { min, max } = breed.weightKg

  it.each<[string, Partial<Care>, string]>([
    ['everything is comfortable', {}, 'Muy bien'],
    ['hunger is middling', { hunger: 0.5 }, 'Bien'],
    ['hunger is at the comfortable edge', { hunger: 0.4 }, 'Bien'],
    ['cleanliness is middling', { cleanliness: 0.5 }, 'Bien'],
    ['cleanliness is at the comfortable edge', { cleanliness: 0.8 }, 'Bien'],
    ['happiness is middling', { happiness: 0.5 }, 'Bien'],
    ['happiness is at the comfortable edge', { happiness: 0.6 }, 'Bien'],
    ['hunger is at the worrying edge', { hunger: 0.9 }, 'Bien'],
    ['cleanliness is at the worrying edge', { cleanliness: 0.3 }, 'Bien'],
    ['the weight is at the bottom of the range', { weightKg: min }, 'Muy bien'],
    ['the weight is at the top of the range', { weightKg: max }, 'Muy bien'],
    ['the weight is a little under', { weightKg: 3.4 }, 'Bien'],
    ['the weight is a little over', { weightKg: 5.1 }, 'Bien'],
    ['the weight is just inside the lower margin', { weightKg: 3.16 }, 'Bien'],
    ['the weight is at the lower margin', { weightKg: min * (1 - 0.1) }, 'Bien'],
    ['the weight is just inside the upper margin', { weightKg: 5.49 }, 'Bien'],
    ['the weight is at the upper margin', { weightKg: max * (1 + 0.1) }, 'Bien'],
    ['it is hungry', { hunger: 0.91 }, 'Necesita cuidados'],
    ['it is dirty', { cleanliness: 0.29 }, 'Necesita cuidados'],
    ['the weight is far over', { weightKg: 5.6 }, 'Necesita cuidados'],
    ['the weight is just past the upper margin', { weightKg: 5.51 }, 'Necesita cuidados'],
    ['the weight is far under', { weightKg: 3.1 }, 'Necesita cuidados'],
    ['the weight is just past the lower margin', { weightKg: 3.14 }, 'Necesita cuidados'],
  ])('when %s', (_, change, expected) => {
    expect(health({ ...base, ...change }, breed)).toBe(expected)
  })
})

describe('actions', () => {
  const care = createCare(breed, 0)

  it('feed lowers hunger and adds 0.02 kg per meal', () => {
    const fed = feed({ ...care, hunger: 0.8 }, breed)
    expect(fed.hunger).toBeCloseTo(0.1)
    expect(fed.weightKg).toBeCloseTo(4.27)
    expect(feed({ ...care, hunger: 0.1 }, breed).hunger).toBe(0)
    expect(feed({ ...care, hunger: 0.8 }, breed, 0.5).hunger).toBeCloseTo(0.45)
  })

  it('exercise removes 0.004 kg per minute and never goes below the floor', () => {
    expect(exercise(care, 600, breed).weightKg).toBeCloseTo(4.21)
    expect(exercise({ ...care, weightKg: 3 }, 6000, breed).weightKg).toBeCloseTo(2.975)
    expect(feed({ ...care, weightKg: 5.7 }, breed, 5).weightKg).toBeCloseTo(5.75)
  })

  it('soil, wash and dry move cleanliness and wetness inside [0, 1]', () => {
    expect(soil(care, 0.4).cleanliness).toBeCloseTo(0.6)
    expect(soil(care, 5).cleanliness).toBe(0)
    const washed = wash({ ...care, cleanliness: 0.5 }, 0.3)
    expect(washed.cleanliness).toBeCloseTo(0.8)
    expect(washed.wet).toBe(1)
    expect(wash(care, 2).cleanliness).toBe(1)
    // Left alone it dries in about 10 min
    expect(dry(washed, 300).wet).toBeCloseTo(0.5)
    expect(dry(washed, 600).wet).toBe(0)
  })

  it('rest recovers a quarter of the energy per hour', () => {
    expect(rest({ ...care, energy: 0.2 }, 3600).energy).toBeCloseTo(0.45)
    expect(rest(care, 36000).energy).toBe(1)
  })

  it('tire spends energy slowly while the puppy moves about', () => {
    expect(tire({ ...care, energy: 0.8 }, 3600).energy).toBeCloseTo(0.8 - ENERGY_MOVE_LOSS_PER_HOUR)
    expect(tire(care, 360000).energy).toBe(0)
  })
})

describe('special food', () => {
  const care = { ...createCare(breed, 0), happiness: 0.4, shine: 0.2, energy: 0.5 }

  it('premium cheers it up and makes the coat shine', () => {
    const after = savour(care, 'premium', breed)
    expect(after.happiness).toBeGreaterThan(care.happiness)
    expect(after.shine).toBeCloseTo(care.shine + PREMIUM_SHINE)
  })

  it('energy food gives energy back', () => {
    expect(savour(care, 'energy', breed).energy).toBeCloseTo(care.energy + ENERGY_FOOD)
  })

  it('light food puts on half what a meal does', () => {
    const fed = savour(feed(care, breed), 'light', breed)
    expect(fed.weightKg - care.weightKg).toBeCloseTo(MEAL_WEIGHT_KG / 2)
  })
})

describe('treats', () => {
  it('a treat cheers it up a little and puts on a little weight', () => {
    const care = createCare(breed, 0)
    const after = eatTreat(care, breed)
    expect(after.happiness).toBeCloseTo(care.happiness + TREAT_HAPPY)
    expect(after.weightKg).toBeCloseTo(care.weightKg + TREAT_WEIGHT_KG)
  })
})

describe('pee and poop', () => {
  const care = createCare(breed, 0)
  const mess = (kind: Mess['kind'] = 'pee', createdAt = 0): Mess => ({
    kind,
    x: 0,
    z: 0,
    createdAt,
  })

  it('fills the bladder by the hour and a little more after a meal, and empties it', () => {
    expect(fillBladder(care, 3600).bladder).toBeCloseTo(BLADDER_PER_HOUR)
    expect(fillBladder(care, 36000).bladder).toBe(1)
    expect(feed(care, breed).bladder).toBeCloseTo(0.3)
    expect(feed(care, breed, 0.5).bladder).toBeCloseTo(0.15)
    expect(feed(care, breed, 2).bladder).toBeCloseTo(0.3)
    expect(relieve({ ...care, bladder: 1 }).bladder).toBe(0)
  })

  it('is poop a third of the time, more often soon after a meal', () => {
    expect(messKind(0.34, false)).toBe('poop')
    expect(messKind(0.35, false)).toBe('pee')
    expect(messKind(0.36, false)).toBe('pee')
    expect(messKind(0.59, true)).toBe('poop')
    expect(messKind(0.6, true)).toBe('pee')
    expect(messKind(0.61, true)).toBe('pee')
  })

  it('each mess left lowers cleanliness a little, and cleaning it gives it back', () => {
    const one = addMess(care, mess())
    const two = addMess(one, mess('poop'))
    expect(two.messes).toHaveLength(2)
    expect(two.cleanliness).toBeCloseTo(0.94)
    const cleaned = cleanMess(two, two.messes[0]!)
    expect(cleaned.messes).toEqual([two.messes[1]])
    expect(cleaned.cleanliness).toBeCloseTo(0.97)
    expect(cleanMess(two, mess())).toBe(two)
  })

  it('keeps at most two per puppy', () => {
    const full = addMess(addMess(care, mess()), mess())
    expect(addMess(full, mess('poop'))).toBe(full)
    expect(MESS_CAP).toBe(2)
  })

  it('while a mess waits, happiness drifts down by at most 0.1, and only while it waits', () => {
    const messy = addMess({ ...care, happiness: 0.8 }, mess())
    expect(sulk(messy, 60).happiness).toBeCloseTo(0.79)
    const long = sulk(sulk(messy, 3600), 3600)
    expect(long.happiness).toBeCloseTo(0.7)
    expect(sulk(sulk(messy, 360), 3600).happiness).toBeCloseTo(0.7)
    expect(sulk(care, 3600)).toBe(care)
    expect(sulk(messy, 0)).toBe(messy)
    expect(sulk(messy, -60)).toBe(messy)
    expect(sulk(long, 60)).toBe(long)
    // Cleaned up, a new mess can sadden it again, but never by more than 0.1 at a time
    const again = sulk(addMess(cleanMess(long, long.messes[0]!), mess()), 3600)
    expect(again.happiness).toBeCloseTo(0.6)
  })

  it('reads an older record without the new fields as empty', () => {
    const { bladder: _b, messes: _m, gloom: _g, shine: _s, ...old } = care
    expect(withCareDefaults(old)).toEqual(care)
    expect(withCareDefaults(addMess(care, mess()))).toEqual(addMess(care, mess()))
  })
})

describe('catchUp with accidents', () => {
  const start = at(1, 12)
  const spots = [0.1, 0.2, 0.3]
  let n = 0
  const place = () => ({ x: spots[n++ % spots.length]!, z: 0.5 })

  it('leaves at most two messes after 8 h by day, placed where it is told', () => {
    n = 0
    const care = catchUp(createCare(breed, start), breed, start + 8 * HOUR, place, () => 0.9)
    expect(care.messes).toHaveLength(2)
    expect(care.messes.map((m) => [m.kind, m.x, m.z])).toEqual([
      ['pee', 0.1, 0.5],
      ['pee', 0.2, 0.5],
    ])
    expect(care.messes.every((m) => m.createdAt > start && m.createdAt <= start + 8 * HOUR)).toBe(
      true,
    )
    expect(care.bladder).toBeLessThan(1)
    expect(care.happiness).toBeGreaterThanOrEqual(0.4 - 1e-9)
    expect(health(care, breed)).not.toBe('Necesita cuidados')
  })

  it('never more than two in all, counting those already there', () => {
    n = 0
    const before = addMess(createCare(breed, start), {
      kind: 'poop',
      x: 0,
      z: 0,
      createdAt: start,
    })
    const care = catchUp(before, breed, start + 30 * 24 * HOUR, place, () => 0.1)
    expect(care.messes).toHaveLength(2)
    expect(care.messes[1]!.kind).toBe('poop')
  })

  it('holds on overnight: asleep the bladder does not fill', () => {
    const night = at(1, 21)
    const care = catchUp(createCare(breed, night), breed, night + 12 * HOUR, place)
    expect(care.messes).toEqual([])
    expect(care.bladder).toBeCloseTo(BLADDER_PER_HOUR)
  })

  it('without anywhere to put them, it keeps the bladder full for the room', () => {
    const care = catchUp(createCare(breed, start), breed, start + 8 * HOUR)
    expect(care.messes).toEqual([])
    expect(care.bladder).toBe(1)
  })
})

describe('catchUp with accidents in detail', () => {
  const start = at(1, 12)
  const spot = { x: 0.1, z: 0.5 }
  const waiting = (createdAt: number, kind: Mess['kind'] = 'pee'): Mess => ({
    kind,
    x: 0,
    z: 0,
    createdAt,
  })

  it('with two already waiting, each full bladder goes in the garden and place is not asked', () => {
    const full = addMess(addMess(createCare(breed, start), waiting(start)), waiting(start))
    const care = catchUp(full, breed, start + 8 * HOUR, () => null)
    expect(care.messes).toEqual(full.messes)
    expect(care.bladder).toBeCloseTo(0.8)
  })

  it('tells place what is already on the floor, and the draw decides pee or poop', () => {
    const seen: number[] = []
    const place = (_kind: Mess['kind'], taken: readonly Mess[]) => (seen.push(taken.length), spot)
    const before = addMess(createCare(breed, start), waiting(start, 'poop'))
    const care = catchUp(before, breed, start + 8 * HOUR, place, () => 0.5)
    expect(seen).toEqual([1])
    expect(care.messes.map((m) => m.kind)).toEqual(['poop', 'pee'])
  })

  it('an accident empties the bladder', () => {
    const care = catchUp(createCare(breed, start), breed, start + 3.5 * HOUR, () => spot)
    expect(care.messes).toHaveLength(1)
    expect(care.bladder).toBeCloseTo(0.225)
  })

  it('has an accident when the bladder reaches exactly full', () => {
    const step = (BLADDER_PER_HOUR * 5) / 60
    const almost = { ...createCare(breed, start), bladder: 1 - step }
    const care = catchUp(almost, breed, start + 5 * 60_000, () => spot)
    expect(care.messes).toHaveLength(1)
  })

  it('sulks from when it was last seen, not from when the mess was left', () => {
    const left = {
      ...createCare(breed, start),
      happiness: 0.8,
      messes: [waiting(start - 10 * HOUR)],
    }
    const care = catchUp(left, breed, start + 5 * 60_000)
    expect(care.happiness).toBeCloseTo(0.8 - 0.05 / 12 - 0.05)
  })

  it('sulks from when a mess left during the absence was made', () => {
    const left = { ...createCare(breed, start), happiness: 0.8, bladder: 0.97 }
    const care = catchUp(left, breed, start + 15 * 60_000, () => spot)
    expect(care.messes[0]!.createdAt).toBe(start + 10 * 60_000)
    expect(care.happiness).toBeCloseTo(0.8 - 0.0125 - 0.05)
  })

  it('never takes the cleanliness below zero when coming back', () => {
    const dirty = { ...createCare(breed, start), cleanliness: 0.02 }
    expect(
      comeBack(
        dirty,
        breed,
        start + 3 * 24 * HOUR,
        () => spot,
        () => 0.9,
      ).cleanliness,
    ).toBe(0)
  })

  it('comes back with half of the dirt of an absence on top of the messes already there', () => {
    const left = addMess(createCare(breed, start), waiting(start))
    const back = comeBack(
      left,
      breed,
      start + 3 * 24 * HOUR,
      () => spot,
      () => 0.9,
    )
    expect(back.messes).toHaveLength(2)
    expect(back.cleanliness).toBeCloseTo(0.68)
  })
})

describe('shine', () => {
  const start = at(1, 12)

  it('brushing raises the shine and happiness, never past 1', () => {
    const care = createCare(breed, start)
    const brushed = groom(care, 0.3, 0.1)
    expect([brushed.shine, brushed.happiness]).toEqual([0.3, 0.6])
    expect(groom(brushed, 2, 2)).toMatchObject({ shine: 1, happiness: 1 })
  })

  it('fades over about a day, in the room and away', () => {
    const shiny = { ...createCare(breed, start), shine: 1 }
    expect(dull(shiny, 6 * 3600).shine).toBeCloseTo(0.75)
    expect(dull(dull(shiny, 30 * 3600), 1).shine).toBe(0)
    expect(catchUp(shiny, breed, start + 12 * HOUR).shine).toBeCloseTo(0.5)
    expect(catchUp(shiny, breed, start + 3 * 24 * HOUR).shine).toBe(0)
  })

  it('a dull coat stays the same care', () => {
    const care = createCare(breed, start)
    expect(dull(care, 3600)).toBe(care)
  })
})

describe('in the room', () => {
  it('gets hungry by the hour, up to 1', () => {
    const care = { ...createCare(breed, 0), hunger: 0.3 }
    expect(getHungry(care, 3600).hunger).toBeCloseTo(0.42)
    expect(getHungry({ ...care, hunger: 0.99 }, 3600).hunger).toBe(1)
  })

  it('settles toward one half as catchUp does, from either side, without overshooting', () => {
    const care = createCare(breed, 0)
    expect(settle({ ...care, happiness: 1 }, 3600).happiness).toBeCloseTo(0.95)
    expect(settle({ ...care, happiness: 0.2 }, 3600).happiness).toBeCloseTo(0.25)
    expect(settle({ ...care, happiness: 0.52 }, 3600).happiness).toBe(0.5)
    expect(settle({ ...care, happiness: 1 }, 3600).happiness).toBeCloseTo(
      catchUp({ ...care, happiness: 1 }, breed, HOUR).happiness,
    )
  })

  it('cheers up with play, never past 1', () => {
    const care = { ...createCare(breed, 0), happiness: 0.5 }
    expect(cheer(care, 0.1).happiness).toBeCloseTo(0.6)
    expect(cheer(care, 2).happiness).toBe(1)
  })

  it('above one half, each gain shrinks with the room left, the brush too', () => {
    const care = createCare(breed, 0)
    expect(cheer({ ...care, happiness: 0.3 }, 0.1).happiness).toBeCloseTo(0.4)
    expect(cheer({ ...care, happiness: 0.75 }, 0.1).happiness).toBeCloseTo(0.8)
    expect(cheer({ ...care, happiness: 0.9 }, 0.1).happiness).toBeCloseTo(0.92)
    expect(groom({ ...care, happiness: 0.9 }, 0, 0.1).happiness).toBeCloseTo(0.92)
  })
})

describe('comeBack', () => {
  const place = () => ({ x: 0, z: 0.5 })

  it('after 3 days shows half the lost cleanliness as dirt, and health stays Bien or better', () => {
    const left = { ...createCare(breed, at(15, 12)), hunger: 0.2 }
    const back = comeBack(left, breed, at(18, 12), place, () => 0.9)
    const away = catchUp(left, breed, at(18, 12), place, () => 0.9)
    expect(back.hunger).toBeCloseTo(away.hunger)
    expect(back.messes).toEqual(away.messes)
    expect(back.messes).toHaveLength(2)
    const drift = 1 - (away.cleanliness + 0.06)
    expect(drift).toBeCloseTo(0.55)
    expect(back.cleanliness).toBeCloseTo(1 - drift / 2 - 0.06)
    expect(health(back, breed)).toBe('Bien')
  })

  it('a short absence takes off half the hourly cleanliness, and a cleaner coat stays as it was', () => {
    const left = { ...createCare(breed, at(15, 22)), cleanliness: 0.9 }
    expect(comeBack(left, breed, at(15, 23)).cleanliness).toBeCloseTo(0.89)
    const muddy = { ...left, cleanliness: 0.4 }
    expect(comeBack(muddy, breed, at(15, 23)).cleanliness).toBe(0.4)
  })
})
