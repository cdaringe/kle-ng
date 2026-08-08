import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { Key } from '@adamws/kle-serial'
import { useKeyboardStore } from '../keyboard'
import { useLayoutTransformsStore, type TranslationLayoutTransform } from '../layoutTransforms'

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
})
