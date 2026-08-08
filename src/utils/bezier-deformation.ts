import type { Key } from '@/stores/keyboard'
import { getKeyCenter } from './keyboard-geometry'

export type BezierPoint = { x: number; y: number }
export type CubicBezier = [BezierPoint, BezierPoint, BezierPoint, BezierPoint]

export interface DeformedKey {
  key: Key
  center: BezierPoint
  angle: number
}

const polygon = ({ key, center, angle }: DeformedKey, gap: number): BezierPoint[] => {
  const hw = (key.width || 1) / 2 + gap / 2
  const hh = (key.height || 1) / 2 + gap / 2
  const r = (angle * Math.PI) / 180
  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([x, y]) => ({
    x: center.x + x! * Math.cos(r) - y! * Math.sin(r),
    y: center.y + x! * Math.sin(r) + y! * Math.cos(r),
  }))
}

const separation = (a: DeformedKey, b: DeformedKey, gap: number): BezierPoint | null => {
  const pa = polygon(a, gap)
  const pb = polygon(b, gap)
  let smallest = Infinity
  let result = { x: 0, y: 0 }
  for (const shape of [pa, pb])
    for (let i = 0; i < 4; i++) {
      const p = shape[i]!
      const q = shape[(i + 1) % 4]!
      const raw = { x: -(q.y - p.y), y: q.x - p.x }
      const size = Math.hypot(raw.x, raw.y)
      const axis = { x: raw.x / size, y: raw.y / size }
      const aa = pa.map((v) => v.x * axis.x + v.y * axis.y)
      const bb = pb.map((v) => v.x * axis.x + v.y * axis.y)
      const overlap =
        Math.min(Math.max(...aa), Math.max(...bb)) - Math.max(Math.min(...aa), Math.min(...bb))
      if (overlap <= 0) return null
      if (overlap < smallest) {
        smallest = overlap
        result = { x: axis.x * overlap, y: axis.y * overlap }
      }
    }
  const between = { x: b.center.x - a.center.x, y: b.center.y - a.center.y }
  if (between.x * result.x + between.y * result.y < 0) result = { x: -result.x, y: -result.y }
  return result
}

/** Relax colliding key bodies while keeping their target contour recognizable. */
export function resolveDeformationCollisions(keys: DeformedKey[], gap: number): DeformedKey[] {
  const result = keys.map((item) => ({ ...item, center: { ...item.center } }))
  for (let pass = 0; pass < 80; pass++) {
    let moved = false
    for (let i = 0; i < result.length; i++)
      for (let j = i + 1; j < result.length; j++) {
        const shift = separation(result[i]!, result[j]!, gap)
        if (!shift) continue
        moved = true
        // Earlier/later keys move apart equally, preserving the block's center of mass.
        result[i]!.center.x -= shift.x * 0.51
        result[i]!.center.y -= shift.y * 0.51
        result[j]!.center.x += shift.x * 0.51
        result[j]!.center.y += shift.y * 0.51
      }
    if (!moved) break
  }
  return result
}

export const cubicPoint = (curve: CubicBezier, t: number): BezierPoint => {
  const [a, b, c, d] = curve
  const u = 1 - t
  return {
    x: u ** 3 * a.x + 3 * u ** 2 * t * b.x + 3 * u * t ** 2 * c.x + t ** 3 * d.x,
    y: u ** 3 * a.y + 3 * u ** 2 * t * b.y + 3 * u * t ** 2 * c.y + t ** 3 * d.y,
  }
}

export const cubicTangent = (curve: CubicBezier, t: number): BezierPoint => {
  const [a, b, c, d] = curve
  const u = 1 - t
  return {
    x: 3 * u ** 2 * (b.x - a.x) + 6 * u * t * (c.x - b.x) + 3 * t ** 2 * (d.x - c.x),
    y: 3 * u ** 2 * (b.y - a.y) + 6 * u * t * (c.y - b.y) + 3 * t ** 2 * (d.y - c.y),
  }
}

/**
 * Bend a 2D key block around a curve spine. Along-spine position and signed distance
 * from the original endpoint chord are retained, so rows remain rows and columns compact.
 */
export function deformKeyBlock(
  keys: Key[],
  curve: CubicBezier,
  followCurve = true,
  referenceCurve: CubicBezier = curve,
): DeformedKey[] {
  const chord = {
    x: referenceCurve[3].x - referenceCurve[0].x,
    y: referenceCurve[3].y - referenceCurve[0].y,
  }
  const length = Math.hypot(chord.x, chord.y) || 1
  const axis = { x: chord.x / length, y: chord.y / length }
  const normal = { x: -axis.y, y: axis.x }
  return keys.map((key) => {
    const original = getKeyCenter(key)
    const relative = {
      x: original.x - referenceCurve[0].x,
      y: original.y - referenceCurve[0].y,
    }
    const t = Math.max(0, Math.min(1, (relative.x * axis.x + relative.y * axis.y) / length))
    const offset = relative.x * normal.x + relative.y * normal.y
    const onCurve = cubicPoint(curve, t)
    const tangent = cubicTangent(curve, t)
    const tangentLength = Math.hypot(tangent.x, tangent.y) || 1
    const localNormal = { x: -tangent.y / tangentLength, y: tangent.x / tangentLength }
    const tangentAngle = (Math.atan2(tangent.y, tangent.x) * 180) / Math.PI
    const chordAngle = (Math.atan2(chord.y, chord.x) * 180) / Math.PI
    return {
      key,
      center: { x: onCurve.x + localNormal.x * offset, y: onCurve.y + localNormal.y * offset },
      angle: followCurve
        ? (key.rotation_angle || 0) + tangentAngle - chordAngle
        : key.rotation_angle || 0,
    }
  })
}

export function defaultCurveForKeys(keys: Key[]): CubicBezier {
  const centers = keys.map(getKeyCenter)
  const minX = Math.min(...centers.map((p) => p.x))
  const maxX = Math.max(...centers.map((p) => p.x))
  const midY = (Math.min(...centers.map((p) => p.y)) + Math.max(...centers.map((p) => p.y))) / 2
  const span = maxX - minX || 1
  return [
    { x: minX, y: midY },
    { x: minX + span / 3, y: midY },
    { x: minX + (2 * span) / 3, y: midY },
    { x: maxX, y: midY },
  ]
}
