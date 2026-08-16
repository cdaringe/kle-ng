<template>
  <svg
    v-if="visible"
    ref="overlayRef"
    class="bezier-overlay"
    :width="canvasWidth"
    :height="canvasHeight"
  >
    <path v-if="editing && editingKind === 'bezier'" :d="pathData" class="curve" />
    <line
      v-if="editing && editingKind === 'bezier'"
      :x1="screenPoints[0]?.x"
      :y1="screenPoints[0]?.y"
      :x2="screenPoints[1]?.x"
      :y2="screenPoints[1]?.y"
      class="control-line"
    />
    <line
      v-if="editing && editingKind === 'bezier'"
      :x1="screenPoints[2]?.x"
      :y1="screenPoints[2]?.y"
      :x2="screenPoints[3]?.x"
      :y2="screenPoints[3]?.y"
      class="control-line"
    />
    <g
      v-if="editing && editingKind === 'bezier'"
      v-for="(point, index) in screenPoints"
      :key="index"
      class="handle"
      @mousedown.stop.prevent="startDrag(index, $event)"
    >
      <circle :cx="point.x" :cy="point.y" :r="index === 0 || index === 3 ? 8 : 7" />
      <text :x="point.x" :y="point.y + 4">{{ index + 1 }}</text>
    </g>
  </svg>

  <Teleport to="body">
    <section v-if="visible" class="bezier-controls" aria-label="Layout transforms" @mousedown.stop>
      <header class="transform-header">
        <strong>Layout transforms</strong
        ><small>{{
          editing ? `${original.length} keys` : `${transformStore.transforms.length} transforms`
        }}</small>
      </header>
      <template v-if="editing">
        <div v-if="editingKind === 'bezier'" class="edit-controls">
          <label class="form-check-label small"
            ><input
              v-model="followCurve"
              class="form-check-input me-1"
              type="checkbox"
              @change="preview"
            />
            Follow curve rotation</label
          >
          <label class="small"
            >Gap
            <input
              v-model.number="gap"
              class="form-control form-control-sm"
              type="number"
              min="0"
              step="0.025"
              @input="preview"
          /></label>
          <button class="btn btn-secondary btn-sm" @click="cancel">Cancel</button>
          <button
            v-if="activeTransformId"
            class="btn btn-outline-danger btn-sm"
            @click="deleteActiveTransform"
          >
            Delete transform
          </button>
          <button class="btn btn-primary btn-sm" @click="apply">Save transform</button>
        </div>
        <div v-else class="edit-controls">
          <label class="small"
            >X
            <input
              v-model.number="translationX"
              class="form-control form-control-sm"
              type="number"
              step="0.25"
          /></label>
          <label class="small"
            >Y
            <input
              v-model.number="translationY"
              class="form-control form-control-sm"
              type="number"
              step="0.25"
          /></label>
          <span class="small text-muted">U</span>
          <button class="btn btn-secondary btn-sm" @click="cancel">Cancel</button>
          <button
            v-if="activeTransformId"
            class="btn btn-outline-danger btn-sm"
            @click="deleteActiveTransform"
          >
            Delete transform
          </button>
          <button class="btn btn-primary btn-sm" @click="apply">Save move</button>
        </div>
      </template>
      <template v-else>
        <div class="transform-list">
          <div
            v-for="transform in transformStore.transforms"
            :key="transform.id"
            class="transform-row"
          >
            <button
              class="btn btn-sm"
              :class="transform.enabled ? 'btn-success' : 'btn-outline-secondary'"
              @click="toggle(transform.id)"
            >
              {{ transform.enabled ? 'On' : 'Off' }}
            </button>
            <span>{{ transform.name }}</span>
            <button class="btn btn-outline-primary btn-sm" @click="edit(transform.id)">Edit</button>
            <button class="btn btn-outline-danger btn-sm" @click="remove(transform.id)">
              Remove
            </button>
          </div>
        </div>
        <div class="transform-actions">
          <button
            v-if="store.selectedKeys.length > 1"
            class="btn btn-primary btn-sm"
            @click="beginNew"
          >
            New contour
          </button>
          <button
            v-if="store.selectedKeys.length > 0"
            class="btn btn-outline-primary btn-sm"
            @click="beginTranslation"
          >
            New move
          </button>
          <button class="btn btn-secondary btn-sm" @click="close">Close</button>
        </div>
      </template>
    </section>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onUnmounted } from 'vue'
import { useKeyboardStore, type Key } from '@/stores/keyboard'
import { useLayoutTransformsStore } from '@/stores/layoutTransforms'
import {
  defaultCurveForKeys,
  deformKeyBlock,
  resolveDeformationCollisions,
  type CubicBezier,
} from '@/utils/bezier-deformation'

const props = defineProps<{
  visible: boolean
  canvasWidth: number
  canvasHeight: number
  zoom: number
  unit: number
  coordinateOffset: { x: number; y: number }
}>()
const emit = defineEmits<{ close: []; dragStateChange: [dragging: boolean] }>()
const store = useKeyboardStore()
const transformStore = useLayoutTransformsStore()
const overlayRef = ref<SVGSVGElement>()
const curve = ref<CubicBezier>([
  { x: 0, y: 0 },
  { x: 0, y: 0 },
  { x: 0, y: 0 },
  { x: 0, y: 0 },
])
const referenceCurve = ref<CubicBezier>(curve.value)
const original = ref<Array<{ key: Key; state: Record<string, number | undefined>; source: Key }>>(
  [],
)
const editSessionGeometry = ref<Array<{ key: Key; state: Record<string, number | undefined> }>>([])
const dragging = ref<number | null>(null)
const followCurve = ref(true)
const gap = ref(0.05)
const editing = ref(false)
const editingKind = ref<'bezier' | 'translation'>('bezier')
const activeTransformId = ref<string | null>(null)
const translationX = ref(0)
const translationY = ref(0)
let previewFrame: number | null = null
let dragFrame: number | null = null
let pendingDragPosition: { clientX: number; clientY: number } | null = null
const toScreen = (p: { x: number; y: number }) => ({
  x: (p.x * props.unit + props.coordinateOffset.x) * props.zoom,
  y: (p.y * props.unit + props.coordinateOffset.y) * props.zoom,
})
const screenPoints = computed(() => curve.value.map(toScreen))
const pathData = computed(() => {
  const p = screenPoints.value
  return `M ${p[0]!.x} ${p[0]!.y} C ${p[1]!.x} ${p[1]!.y}, ${p[2]!.x} ${p[2]!.y}, ${p[3]!.x} ${p[3]!.y}`
})

const renderPreview = () => {
  if (!editing.value) return
  if (activeTransformId.value) {
    const stored = transformStore.transforms.find((item) => item.id === activeTransformId.value)
    if (!stored) return
    const override =
      editingKind.value === 'translation' && stored.type === 'translation'
        ? { ...stored, x: translationX.value, y: translationY.value }
        : stored.type === 'bezier'
          ? {
              ...stored,
              curve: curve.value.map((point) => ({ ...point })) as CubicBezier,
              followCurve: followCurve.value,
              gap: gap.value,
            }
          : stored
    transformStore.replay(store.keys, undefined, override)
    store.notifyKeysModified()
    return
  }
  if (editingKind.value === 'translation') {
    original.value.forEach(({ key, source }) => {
      Object.assign(key, {
        x: source.x + translationX.value,
        y: source.y + translationY.value,
        rotation_x:
          source.rotation_x === undefined ? undefined : source.rotation_x + translationX.value,
        rotation_y:
          source.rotation_y === undefined ? undefined : source.rotation_y + translationY.value,
      })
    })
    store.notifyKeysModified()
    return
  }
  const deformed = resolveDeformationCollisions(
    deformKeyBlock(
      original.value.map((item) => item.source),
      curve.value,
      followCurve.value,
      referenceCurve.value,
    ),
    Math.max(0, gap.value || 0),
  )
  deformed.forEach((item, index) => {
    const target = original.value[index]?.key
    if (!target) return
    Object.assign(target, {
      x: item.center.x - (target.width || 1) / 2,
      y: item.center.y - (target.height || 1) / 2,
      rotation_x: item.center.x,
      rotation_y: item.center.y,
      rotation_angle: item.angle,
    })
  })
  store.notifyKeysModified()
}
const preview = () => {
  if (previewFrame !== null) return
  previewFrame = requestAnimationFrame(() => {
    previewFrame = null
    renderPreview()
  })
}
const restore = () => {
  original.value.forEach(({ key, state }) => Object.assign(key, state))
  store.notifyKeysModified()
}
const captureEditSessionGeometry = () => {
  editSessionGeometry.value = store.keys.map((key) => ({ key, state: geometryState(key) }))
}
const restoreEditSessionGeometry = () => {
  editSessionGeometry.value.forEach(({ key, state }) => Object.assign(key, state))
  store.notifyKeysModified()
}
const cancelPendingPreview = () => {
  if (previewFrame === null) return
  cancelAnimationFrame(previewFrame)
  previewFrame = null
}
const cancel = () => {
  cancelPendingPreview()
  // Cancel must restore the exact pixels/geometry present when editing began. Replaying the
  // transform stack is not equivalent: collision relaxation and floating-point operations can
  // produce a slightly different curve even when the stored transform itself was never changed.
  restoreEditSessionGeometry()
  editing.value = false
  transformStore.isEditing = false
  activeTransformId.value = null
  store.notifyKeysModified()
}
const apply = () => {
  cancelPendingPreview()
  restore()
  if (editingKind.value === 'translation') {
    if (!transformStore.transforms.length) transformStore.captureBase(store.keys)
    if (activeTransformId.value) {
      transformStore.updateTranslation(
        activeTransformId.value,
        translationX.value,
        translationY.value,
      )
    } else {
      transformStore.addTranslation(
        original.value.map(({ key }) => store.keys.indexOf(key)),
        translationX.value,
        translationY.value,
      )
    }
  } else if (activeTransformId.value) {
    transformStore.update(activeTransformId.value, {
      curve: curve.value.map((p) => ({ ...p })) as CubicBezier,
      followCurve: followCurve.value,
      gap: gap.value,
    })
  } else {
    if (!transformStore.transforms.length) transformStore.captureBase(store.keys)
    transformStore.add({
      keyIndices: original.value.map(({ key }) => store.keys.indexOf(key)),
      curve: curve.value.map((p) => ({ ...p })) as CubicBezier,
      referenceCurve: referenceCurve.value,
      followCurve: followCurve.value,
      gap: gap.value,
    })
  }
  transformStore.replay(store.keys)
  store.saveState()
  editing.value = false
  transformStore.isEditing = false
  activeTransformId.value = null
}

const beginNew = () => {
  captureEditSessionGeometry()
  activeTransformId.value = null
  original.value = store.selectedKeys.map(snapshot)
  curve.value = defaultCurveForKeys(original.value.map((item) => item.source))
  referenceCurve.value = curve.value.map((p) => ({ ...p })) as CubicBezier
  editing.value = true
  editingKind.value = 'bezier'
  transformStore.isEditing = true
  preview()
}
const beginTranslation = () => {
  captureEditSessionGeometry()
  activeTransformId.value = null
  original.value = store.selectedKeys.map(snapshot)
  translationX.value = 0
  translationY.value = 0
  editingKind.value = 'translation'
  editing.value = true
  transformStore.isEditing = true
}
const edit = (id: string) => {
  const transform = transformStore.transforms.find((item) => item.id === id)
  if (!transform) return
  captureEditSessionGeometry()
  // Keep the fully composed layout visible. Preview substitutes an in-memory
  // definition at this transform's original position in the stack.
  original.value = transform.keyIndices
    .map((index) => store.keys[index])
    .filter((key): key is Key => key !== undefined)
    .map(snapshot)
  activeTransformId.value = id
  editing.value = true
  transformStore.isEditing = true
  if (transform.type === 'translation') {
    editingKind.value = 'translation'
    translationX.value = transform.x
    translationY.value = transform.y
    return
  }
  editingKind.value = 'bezier'
  curve.value = transform.curve.map((p) => ({ ...p })) as CubicBezier
  referenceCurve.value = transform.referenceCurve.map((p) => ({ ...p })) as CubicBezier
  followCurve.value = transform.followCurve
  gap.value = transform.gap
  preview()
}
const toggle = (id: string) => {
  transformStore.toggle(id, store.keys)
  store.notifyKeysModified()
  store.saveState()
}
const remove = (id: string) => {
  transformStore.remove(id, store.keys)
  store.notifyKeysModified()
  store.saveState()
}
const deleteActiveTransform = () => {
  const id = activeTransformId.value
  if (!id) return
  cancelPendingPreview()
  transformStore.remove(id, store.keys)
  activeTransformId.value = null
  editing.value = false
  transformStore.isEditing = false
  store.notifyKeysModified()
  store.saveState()
}
const close = () => {
  transformStore.isEditing = false
  store.setCanvasMode('select')
  emit('close')
}
const geometryState = (key: Key) => ({
  x: key.x,
  y: key.y,
  rotation_x: key.rotation_x,
  rotation_y: key.rotation_y,
  rotation_angle: key.rotation_angle,
})
const snapshot = (key: Key) => ({
  key,
  state: geometryState(key),
  source: Object.assign(Object.create(Object.getPrototypeOf(key)), key),
})

watch(
  () => props.visible,
  (visible) => {
    if (!visible) return
    editing.value = false
    transformStore.isEditing = false
    if (!transformStore.transforms.length && store.selectedKeys.length > 1) beginNew()
  },
)
watch([translationX, translationY], () => {
  if (editing.value && editingKind.value === 'translation') preview()
})
const startDrag = (index: number, event: MouseEvent) => {
  dragging.value = index
  emit('dragStateChange', true)
  move(event)
  document.addEventListener('mousemove', move)
  document.addEventListener('mouseup', stopDrag)
}
const move = (event: MouseEvent) => {
  if (dragging.value === null || !overlayRef.value) return
  pendingDragPosition = { clientX: event.clientX, clientY: event.clientY }
  if (dragFrame !== null) return
  dragFrame = requestAnimationFrame(flushDragPosition)
}
const flushDragPosition = () => {
  dragFrame = null
  if (dragging.value === null || !overlayRef.value || !pendingDragPosition) return
  const { clientX, clientY } = pendingDragPosition
  pendingDragPosition = null
  const rect = overlayRef.value.getBoundingClientRect()
  curve.value[dragging.value] = {
    x: ((clientX - rect.left) / props.zoom - props.coordinateOffset.x) / props.unit,
    y: ((clientY - rect.top) / props.zoom - props.coordinateOffset.y) / props.unit,
  }
  curve.value = [...curve.value] as CubicBezier
  // Coalesce pointer sampling, curve DOM updates, and deformation into one update per
  // animation frame instead of producing reactive work for every mousemove event.
  cancelPendingPreview()
  renderPreview()
}
const stopDrag = () => {
  const wasDragging = dragging.value !== null
  if (dragFrame !== null) {
    cancelAnimationFrame(dragFrame)
    dragFrame = null
    flushDragPosition()
  }
  dragging.value = null
  pendingDragPosition = null
  document.removeEventListener('mousemove', move)
  document.removeEventListener('mouseup', stopDrag)
  if (wasDragging) emit('dragStateChange', false)
}
const keydown = (event: KeyboardEvent) => {
  if (!props.visible) return
  if (event.key === 'Escape') editing.value ? cancel() : close()
  if (event.key === 'Enter' && editing.value) apply()
}
onMounted(() => document.addEventListener('keydown', keydown))
onUnmounted(() => {
  if (previewFrame !== null) cancelAnimationFrame(previewFrame)
  if (dragFrame !== null) cancelAnimationFrame(dragFrame)
  stopDrag()
  document.removeEventListener('keydown', keydown)
})
</script>

<style scoped>
.bezier-overlay {
  position: absolute;
  left: 0;
  top: 0;
  z-index: 15;
  pointer-events: none;
  overflow: visible;
}
.curve {
  fill: none;
  stroke: #0d6efd;
  stroke-width: 3;
  stroke-dasharray: 8 5;
}
.control-line {
  stroke: #6ea8fe;
  stroke-width: 1.5;
}
.handle {
  pointer-events: all;
  cursor: grab;
}
.handle circle {
  fill: var(--bs-body-bg);
  stroke: #0d6efd;
  stroke-width: 3;
}
.handle text {
  fill: var(--bs-body-color);
  font: 10px sans-serif;
  text-anchor: middle;
  pointer-events: none;
}
.bezier-controls {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 1045;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
  width: min(380px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: 10px 12px;
  border: 1px solid var(--bs-border-color);
  border-radius: 8px;
  background: var(--bs-body-bg);
  box-shadow: var(--bs-box-shadow-lg);
  overflow: hidden;
}
.transform-header {
  display: flex;
  flex-direction: column;
}
.bezier-controls small {
  color: var(--bs-secondary-color);
}
.edit-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.bezier-controls label:has(input[type='number']) {
  display: flex;
  align-items: center;
  gap: 5px;
}
.bezier-controls input[type='number'] {
  width: 70px;
}
.transform-list {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
}
.transform-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 6px;
  padding: 6px 0;
  border-top: 1px solid var(--bs-border-color-translucent);
}
.transform-row span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.transform-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
@media (max-width: 575.98px) {
  .bezier-controls {
    right: 8px;
    bottom: 8px;
    width: calc(100vw - 16px);
    max-height: calc(100dvh - 16px);
  }
  .transform-row {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }
  .transform-row .btn-outline-danger {
    grid-column: 3;
  }
}
</style>
