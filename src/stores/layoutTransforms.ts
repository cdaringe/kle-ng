import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Key } from './keyboard'
import {
  deformKeyBlock,
  resolveDeformationCollisions,
  type CubicBezier,
} from '@/utils/bezier-deformation'

export interface KeyTransformState {
  x: number
  y: number
  rotation_x?: number
  rotation_y?: number
  rotation_angle?: number
}

export interface BezierLayoutTransform {
  id: string
  name: string
  type: 'bezier'
  enabled: boolean
  keyIndices: number[]
  curve: CubicBezier
  referenceCurve: CubicBezier
  followCurve: boolean
  gap: number
}

export interface TranslationLayoutTransform {
  id: string
  name: string
  type: 'translation'
  enabled: boolean
  keyIndices: number[]
  x: number
  y: number
}

export type LayoutTransform = BezierLayoutTransform | TranslationLayoutTransform

const stateOf = (key: Key): KeyTransformState => ({
  x: key.x,
  y: key.y,
  rotation_x: key.rotation_x,
  rotation_y: key.rotation_y,
  rotation_angle: key.rotation_angle,
})

export const useLayoutTransformsStore = defineStore('layout-transforms', () => {
  const transforms = ref<LayoutTransform[]>([])
  const baseStates = ref<KeyTransformState[]>([])
  const isEditing = ref(false)

  const captureBase = (keys: Key[]) => {
    baseStates.value = keys.map(stateOf)
  }

  const replay = (keys: Key[], excludeId?: string, override?: LayoutTransform) => {
    if (baseStates.value.length !== keys.length) captureBase(keys)
    keys.forEach((key, index) => Object.assign(key, baseStates.value[index]))
    for (const storedTransform of transforms.value) {
      if (storedTransform.id === excludeId || !storedTransform.enabled) continue
      const transform = override?.id === storedTransform.id ? override : storedTransform
      const targets = transform.keyIndices.map((index) => keys[index]).filter(Boolean) as Key[]
      if (transform.type === 'translation') {
        targets.forEach((key) => {
          key.x += transform.x
          key.y += transform.y
          if (key.rotation_x !== undefined) key.rotation_x += transform.x
          if (key.rotation_y !== undefined) key.rotation_y += transform.y
        })
        continue
      }
      const sources = targets.map((key) =>
        Object.assign(Object.create(Object.getPrototypeOf(key)), key),
      )
      const result = resolveDeformationCollisions(
        deformKeyBlock(sources, transform.curve, transform.followCurve, transform.referenceCurve),
        transform.gap,
      )
      result.forEach((item, index) => {
        const key = targets[index]
        if (!key) return
        Object.assign(key, {
          x: item.center.x - (key.width || 1) / 2,
          y: item.center.y - (key.height || 1) / 2,
          rotation_x: item.center.x,
          rotation_y: item.center.y,
          rotation_angle: item.angle,
        })
      })
    }
  }

  const add = (transform: Omit<BezierLayoutTransform, 'id' | 'name' | 'type' | 'enabled'>) => {
    const sequence = transforms.value.length + 1
    transforms.value.push({
      ...transform,
      id: crypto.randomUUID?.() || `bezier-${Date.now()}`,
      name: `Bézier contour ${sequence}`,
      type: 'bezier',
      enabled: true,
    })
  }

  const update = (id: string, values: Partial<BezierLayoutTransform>) => {
    const transform = transforms.value.find((item) => item.id === id)
    if (transform) Object.assign(transform, values)
  }

  const addTranslation = (keyIndices: number[], x: number, y: number) => {
    const sequence = transforms.value.filter((item) => item.type === 'translation').length + 1
    transforms.value.push({
      id: crypto.randomUUID?.() || `translation-${Date.now()}`,
      name: `Move ${sequence}`,
      type: 'translation',
      enabled: true,
      keyIndices,
      x,
      y,
    })
  }

  const updateTranslation = (id: string, x: number, y: number) => {
    const transform = transforms.value.find(
      (item): item is TranslationLayoutTransform => item.id === id && item.type === 'translation',
    )
    if (transform) Object.assign(transform, { x, y })
  }

  const fullySelectedBezierTransforms = (keys: Key[], selectedKeys: Key[]) => {
    const selectedIndices = new Set(selectedKeys.map((key) => keys.indexOf(key)))
    return transforms.value.filter(
      (transform): transform is BezierLayoutTransform =>
        transform.type === 'bezier' &&
        transform.enabled &&
        transform.keyIndices.length > 0 &&
        transform.keyIndices.every((index) => selectedIndices.has(index)),
    )
  }

  /** Keep the parametric transform stack in the same coordinate system as directly moved keys. */
  const recordKeyTranslation = (keys: Key[], selectedKeys: Key[], x: number, y: number) => {
    if (!transforms.value.length || (!x && !y)) return

    const selectedIndices = new Set(selectedKeys.map((key) => keys.indexOf(key)))
    selectedIndices.forEach((index) => {
      const state = baseStates.value[index]
      if (!state) return
      state.x += x
      state.y += y
      if (state.rotation_x !== undefined) state.rotation_x += x
      if (state.rotation_y !== undefined) state.rotation_y += y
    })

    // Moving every key belonging to a contour is a change of coordinate system, not a
    // deformation. Move both the live and reference curves with their source keys so replay
    // produces the exact same rigid translation. A partial selection intentionally leaves the
    // curve fixed, allowing the selected source points to reshape their placement on replay.
    fullySelectedBezierTransforms(keys, selectedKeys).forEach((transform) => {
      for (const curve of [transform.curve, transform.referenceCurve]) {
        curve.forEach((point) => {
          point.x += x
          point.y += y
        })
      }
    })
  }

  const toggle = (id: string, keys: Key[]) => {
    const transform = transforms.value.find((item) => item.id === id)
    if (!transform) return
    // With the whole stack disabled, the visible layout is the new editable base.
    if (!transform.enabled && transforms.value.every((item) => !item.enabled)) captureBase(keys)
    transform.enabled = !transform.enabled
    replay(keys)
  }

  const remove = (id: string, keys: Key[]) => {
    transforms.value = transforms.value.filter((item) => item.id !== id)
    replay(keys)
    if (!transforms.value.length) baseStates.value = []
  }

  const snapshot = () => ({
    transforms: JSON.parse(JSON.stringify(transforms.value)) as LayoutTransform[],
    baseStates: JSON.parse(JSON.stringify(baseStates.value)) as KeyTransformState[],
  })

  const restore = (state?: {
    transforms?: LayoutTransform[]
    baseStates?: KeyTransformState[]
  }) => {
    transforms.value = JSON.parse(JSON.stringify(state?.transforms || []))
    baseStates.value = JSON.parse(JSON.stringify(state?.baseStates || []))
    isEditing.value = false
  }

  return {
    transforms,
    baseStates,
    isEditing,
    captureBase,
    replay,
    add,
    addTranslation,
    update,
    updateTranslation,
    fullySelectedBezierTransforms,
    recordKeyTranslation,
    toggle,
    remove,
    snapshot,
    restore,
  }
})
