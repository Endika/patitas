import { describe, expect, it } from 'vitest'
import { enterRoom, leaveRoom, RoomFull } from '@/domain/room'

describe('room', () => {
  it('throws RoomFull when two are already inside', () => {
    expect(() => enterRoom({ inRoom: ['a', 'b'] }, 'c')).toThrow(RoomFull)
    expect(() => enterRoom({ inRoom: ['a', 'b'] }, 'c')).toThrow(
      expect.objectContaining({ name: 'RoomFull', message: 'The room only fits 2 puppies' }),
    )
  })

  it('returns the same room when the puppy is already in', () => {
    const room = { inRoom: ['a', 'b'] }
    expect(enterRoom(room, 'a')).toEqual(room)
  })

  it('removes a puppy and tolerates one that is not there', () => {
    const room = { inRoom: ['a', 'b'] }
    expect(leaveRoom(room, 'a').inRoom).toEqual(['b'])
    expect(leaveRoom(room, 'z')).toEqual(room)
    expect(room.inRoom).toEqual(['a', 'b'])
  })
})
