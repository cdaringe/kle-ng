import { describe, expect, it } from 'vitest'
import { Key } from '@/stores/keyboard'
import { layoutKeysOnBezier } from '../bezier-layout'

const keys = (count: number) =>
  Array.from({ length: count }, (_, i) => Object.assign(new Key(), { x: i, y: 0 }))

describe('layoutKeysOnBezier', () => {
  it('places every key and bends the middle of the row', () => {
    const result = layoutKeysOnBezier(keys(5), {
      bend: 1,
      gap: 0.1,
      angle: 0,
      followCurve: true,
      reverse: false,
    })
    expect(result).toHaveLength(5)
    expect(result[2]!.rotation_angle).not.toBe(0)
    expect(result[2]!.rotation_y).toBeGreaterThan(result[0]!.rotation_y)
  })

  it('leaves a requested collision gap between large keys', () => {
    const input = keys(3)
    input[0]!.width = 2
    const result = layoutKeysOnBezier(input, {
      bend: 0,
      gap: 0.25,
      angle: 0,
      followCurve: true,
      reverse: false,
    })
    expect(result[1]!.rotation_x - result[0]!.rotation_x).toBeGreaterThanOrEqual(1.75)
  })
})
