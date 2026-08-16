import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { Key } from '@adamws/kle-serial'
import BezierLayoutPanel from '../BezierLayoutPanel.vue'
import { useKeyboardStore } from '@/stores/keyboard'
import { useLayoutTransformsStore } from '@/stores/layoutTransforms'
import type { CubicBezier } from '@/utils/bezier-deformation'

const geometry = (key: Key) => ({
  x: key.x,
  y: key.y,
  rotation_x: key.rotation_x,
  rotation_y: key.rotation_y,
  rotation_angle: key.rotation_angle,
})

describe('BezierLayoutPanel', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => document.body.replaceChildren())

  it('restores the exact pre-edit curve geometry when Cancel is clicked', async () => {
    const keyboard = useKeyboardStore()
    keyboard.keys = [0, 1, 2].map((x) => Object.assign(new Key(), { x, y: 0 }))

    const transforms = useLayoutTransformsStore()
    transforms.captureBase(keyboard.keys)
    const curve: CubicBezier = [
      { x: 0.5, y: 0.5 },
      { x: 1, y: -0.75 },
      { x: 2, y: 1.75 },
      { x: 2.5, y: 0.5 },
    ]
    transforms.add({
      keyIndices: [0, 1, 2],
      curve,
      referenceCurve: curve.map((point) => ({ ...point })) as CubicBezier,
      followCurve: true,
      gap: 0.05,
    })
    transforms.replay(keyboard.keys)

    // The rendered keyboard is authoritative for Cancel, including precision left by prior
    // interactive previews; Cancel must not replace it with a newly replayed approximation.
    keyboard.keys[1]!.y += 1e-9
    const beforeEdit = keyboard.keys.map(geometry)

    mount(BezierLayoutPanel, {
      props: {
        visible: true,
        canvasWidth: 800,
        canvasHeight: 600,
        zoom: 1,
        unit: 54,
        coordinateOffset: { x: 0, y: 0 },
      },
    })

    const editButton = Array.from(document.body.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Edit',
    )
    expect(editButton).toBeDefined()
    editButton!.click()
    await Promise.resolve()

    const cancelButton = Array.from(document.body.querySelectorAll('button')).find(
      (button) => button.textContent?.trim() === 'Cancel',
    )
    expect(cancelButton).toBeDefined()
    cancelButton!.click()
    await Promise.resolve()

    expect(keyboard.keys.map(geometry)).toEqual(beforeEdit)
  })
})
