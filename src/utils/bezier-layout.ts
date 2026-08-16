import type { Key } from '@/stores/keyboard'
import { getKeyCenter } from './keyboard-geometry'

export interface BezierLayoutOptions {
  bend: number
  gap: number
  angle: number
  followCurve: boolean
  reverse: boolean
}

export interface KeyPlacement {
  key: Key
  x: number
  y: number
  rotation_angle: number
  rotation_x: number
  rotation_y: number
}

type Point = { x: number; y: number }
type Box = Point[]

const point = (p0: Point, p1: Point, p2: Point, p3: Point, t: number): Point => {
  const u = 1 - t
  return {
    x: u ** 3 * p0.x + 3 * u ** 2 * t * p1.x + 3 * u * t ** 2 * p2.x + t ** 3 * p3.x,
    y: u ** 3 * p0.y + 3 * u ** 2 * t * p1.y + 3 * u * t ** 2 * p2.y + t ** 3 * p3.y,
  }
}

const boxAt = (key: Key, center: Point, angle: number, padding = 0): Box => {
  const hw = (key.width || 1) / 2 + padding
  const hh = (key.height || 1) / 2 + padding
  const radians = (angle * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  return [
    { x: -hw, y: -hh },
    { x: hw, y: -hh },
    { x: hw, y: hh },
    { x: -hw, y: hh },
  ].map(({ x, y }) => ({ x: center.x + x * cos - y * sin, y: center.y + x * sin + y * cos }))
}

const overlaps = (a: Box, b: Box): boolean => {
  for (const polygon of [a, b]) {
    for (let i = 0; i < polygon.length; i++) {
      const next = polygon[(i + 1) % polygon.length]!
      const current = polygon[i]!
      const axis = { x: -(next.y - current.y), y: next.x - current.x }
      const pa = a.map((p) => p.x * axis.x + p.y * axis.y)
      const pb = b.map((p) => p.x * axis.x + p.y * axis.y)
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false
    }
  }
  return true
}

/** Layout keys on a cubic curve, advancing each key until its rotated body no longer collides. */
export function layoutKeysOnBezier(keys: Key[], options: BezierLayoutOptions): KeyPlacement[] {
  if (!keys.length) return []
  const radians = (options.angle * Math.PI) / 180
  const direction = { x: Math.cos(radians), y: Math.sin(radians) }
  const normal = { x: -direction.y, y: direction.x }
  const ordered = [...keys].sort((a, b) => {
    const ac = getKeyCenter(a)
    const bc = getKeyCenter(b)
    return ac.x * direction.x + ac.y * direction.y - (bc.x * direction.x + bc.y * direction.y)
  })
  if (options.reverse) ordered.reverse()
  const centers = ordered.map(getKeyCenter)
  const centroid = centers.reduce(
    (p, c) => ({ x: p.x + c.x / centers.length, y: p.y + c.y / centers.length }),
    { x: 0, y: 0 },
  )
  const span = Math.max(
    2,
    ordered.reduce(
      (sum, key) => sum + Math.hypot(key.width || 1, key.height || 1) + options.gap,
      0,
    ),
  )
  const p0 = { x: centroid.x - (direction.x * span) / 2, y: centroid.y - (direction.y * span) / 2 }
  const p3 = { x: centroid.x + (direction.x * span) / 2, y: centroid.y + (direction.y * span) / 2 }
  const offset = (options.bend * span) / 4
  const p1 = {
    x: p0.x + (direction.x * span) / 3 + normal.x * offset,
    y: p0.y + (direction.y * span) / 3 + normal.y * offset,
  }
  const p2 = {
    x: p0.x + (direction.x * span * 2) / 3 + normal.x * offset,
    y: p0.y + (direction.y * span * 2) / 3 + normal.y * offset,
  }
  const samples = Array.from({ length: 2001 }, (_, i) => point(p0, p1, p2, p3, i / 2000))
  const result: KeyPlacement[] = []
  const boxes: Box[] = []
  let sampleIndex = 0

  for (const key of ordered) {
    for (; sampleIndex < samples.length; sampleIndex++) {
      const center = samples[sampleIndex]!
      const before = samples[Math.max(0, sampleIndex - 1)]!
      const after = samples[Math.min(samples.length - 1, sampleIndex + 1)]!
      const tangent = (Math.atan2(after.y - before.y, after.x - before.x) * 180) / Math.PI
      const angle = options.followCurve ? tangent : key.rotation_angle || 0
      const box = boxAt(key, center, angle, options.gap / 2)
      if (boxes.every((placed) => !overlaps(placed, box))) {
        result.push({
          key,
          x: center.x - (key.width || 1) / 2,
          y: center.y - (key.height || 1) / 2,
          rotation_angle: angle,
          rotation_x: center.x,
          rotation_y: center.y,
        })
        boxes.push(box)
        sampleIndex++
        break
      }
    }
  }
  return result
}
