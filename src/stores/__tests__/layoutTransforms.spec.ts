import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { Key } from '@adamws/kle-serial'
import { useKeyboardStore } from '../keyboard'
import { useLayoutTransformsStore, type TranslationLayoutTransform } from '../layoutTransforms'
import type { CubicBezier } from '@/utils/bezier-deformation'

describe('layout transform replay', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('previews an edit in its original stack position without changing the stored transform', () => {
    const store = useLayoutTransformsStore()
    const key = Object.assign(new Key(), { x: 0, y: 0 })
    store.captureBase([key])
    store.addTranslation([0], 1, 0)
    store.addTranslation([0], 10, 0)
    store.replay([key])
    expect(key.x).toBe(11)

    const first = store.transforms[0] as TranslationLayoutTransform
    store.replay([key], undefined, { ...first, x: 2 })
    expect(key.x).toBe(12)
    expect(first.x).toBe(1)

    // Cancel is a normal replay of the unchanged stored stack.
    store.replay([key])
    expect(key.x).toBe(11)
  })

  it('restores transforms together with keyboard undo history', async () => {
    const keyboard = useKeyboardStore()
    await Promise.resolve()
    keyboard.addKey({ x: 0, y: 0 })
    const transforms = useLayoutTransformsStore()
    transforms.captureBase(keyboard.keys)
    transforms.addTranslation([0], 2, 0)
    transforms.replay(keyboard.keys)
    keyboard.saveState()

    transforms.remove(transforms.transforms[0]!.id, keyboard.keys)
    keyboard.saveState()
    expect(transforms.transforms).toHaveLength(0)

    keyboard.undo()
    expect(transforms.transforms).toHaveLength(1)
    expect(transforms.transforms[0]!.type).toBe('translation')
    expect(keyboard.keys[0]!.x).toBe(2)

    const forwardIndex = keyboard.history.length - 1
    keyboard.goToHistory(forwardIndex)
    expect(transforms.transforms).toHaveLength(0)
    keyboard.goToHistory(forwardIndex - 1)
    expect(transforms.transforms).toHaveLength(1)
  })

  it('moves a complete bezier group and both of its curves as one rigid translation', () => {
    const store = useLayoutTransformsStore()
    const keys = [
      Object.assign(new Key(), { x: 0, y: 0 }),
      Object.assign(new Key(), { x: 2, y: 0 }),
    ]
    const curve: CubicBezier = [
      { x: 0.5, y: 0.5 },
      { x: 1, y: -0.5 },
      { x: 2, y: -0.5 },
      { x: 2.5, y: 0.5 },
    ]
    store.captureBase(keys)
    store.add({
      keyIndices: [0, 1],
      curve: curve.map((point) => ({ ...point })) as CubicBezier,
      referenceCurve: curve.map((point) => ({ ...point })) as CubicBezier,
      followCurve: true,
      gap: 0,
    })
    store.replay(keys)
    const before = keys.map((key) => ({ x: key.x, y: key.y }))

    store.recordKeyTranslation(keys, keys, 3, -2)
    store.replay(keys)

    expect(keys.map((key) => ({ x: key.x, y: key.y }))).toEqual(
      before.map((point) => ({ x: point.x + 3, y: point.y - 2 })),
    )
    const transform = store.transforms[0]!
    expect(transform.type).toBe('bezier')
    if (transform.type === 'bezier') {
      expect(transform.curve[0]).toEqual({ x: 3.5, y: -1.5 })
      expect(transform.referenceCurve[3]).toEqual({ x: 5.5, y: -1.5 })
    }
  })

  it('does not translate a bezier curve when only part of its group moves', () => {
    const store = useLayoutTransformsStore()
    const keys = [
      Object.assign(new Key(), { x: 0, y: 0 }),
      Object.assign(new Key(), { x: 2, y: 0 }),
    ]
    const curve: CubicBezier = [
      { x: 0.5, y: 0.5 },
      { x: 1, y: 0.5 },
      { x: 2, y: 0.5 },
      { x: 2.5, y: 0.5 },
    ]
    store.captureBase(keys)
    store.add({
      keyIndices: [0, 1],
      curve,
      referenceCurve: curve.map((p) => ({ ...p })) as CubicBezier,
      followCurve: true,
      gap: 0,
    })

    store.recordKeyTranslation(keys, [keys[0]!], 1, 0)

    const transform = store.transforms[0]!
    expect(transform.type === 'bezier' && transform.curve[0]).toEqual({ x: 0.5, y: 0.5 })
    expect(store.baseStates[0]!.x).toBe(1)
    expect(store.baseStates[1]!.x).toBe(2)
  })
})
