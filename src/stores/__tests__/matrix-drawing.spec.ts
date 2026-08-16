import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useKeyboardStore } from '../keyboard'
import { useMatrixDrawingStore } from '../matrix-drawing'

describe('matrix drawing column bus', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('merges arbitrary physical columns onto an existing electrical column', () => {
    const keyboard = useKeyboardStore()
    const drawing = useMatrixDrawingStore()
    keyboard.addKey({ x: 0, y: 0 })
    keyboard.addKey({ x: 21, y: 0 })
    const left = keyboard.keys[0]!
    const right = keyboard.keys[1]!
    left.labels[0] = '0,1'
    right.labels[0] = '0,22'

    drawing.loadExistingAssignments(
      new Map([[0, [left, right]]]),
      new Map([
        [1, [left]],
        [22, [right]],
      ]),
    )

    expect(drawing.connectColumnToBus(22, 1)).toBe(true)
    expect([...drawing.completedColumns.keys()]).toEqual([1])
    expect(drawing.completedColumns.get(1)).toEqual([left, right])
    expect(drawing.columnBusBranches.get(1)).toEqual([[left], [right]])
    expect(left.labels[0]).toBe('0,1')
    expect(right.labels[0]).toBe('0,1')
    expect(drawing.completedRows.get(0)).toEqual([left, right])
    expect(drawing.completedRows.has(1)).toBe(false)

    expect(drawing.clearColumnBusEdge(1, 22)).toBe(true)
    expect(drawing.completedColumns.get(1)).toEqual([left])
    expect(drawing.completedColumns.get(22)).toEqual([right])
    expect(drawing.columnBusEdges).toHaveLength(0)
    expect(right.labels[0]).toBe('0,22')
    expect(drawing.completedRows.get(0)).toEqual([left, right])
  })

  it('keeps the smaller column name regardless of connection direction', () => {
    const keyboard = useKeyboardStore()
    const drawing = useMatrixDrawingStore()
    keyboard.addKey({ x: 0, y: 0 })
    keyboard.addKey({ x: 5, y: 1 })
    const smaller = keyboard.keys[0]!
    const larger = keyboard.keys[1]!
    smaller.labels[0] = '3,4'
    larger.labels[0] = '4,9'
    drawing.loadExistingAssignments(
      new Map([
        [3, [smaller]],
        [4, [larger]],
      ]),
      new Map([
        [4, [smaller]],
        [9, [larger]],
      ]),
    )

    expect(drawing.connectColumnToBus(4, 9)).toBe(true)
    expect(drawing.completedColumns.get(4)).toEqual([smaller, larger])
    expect(drawing.completedColumns.has(9)).toBe(false)
    expect(smaller.labels[0]).toBe('3,4')
    expect(larger.labels[0]).toBe('4,4')
  })

  it('reindexes a whole keyboard half without breaking its row groups', () => {
    const keyboard = useKeyboardStore()
    const drawing = useMatrixDrawingStore()
    for (let index = 0; index < 4; index++) keyboard.addKey({ x: index % 2, y: index >> 1 })
    const [leftTop, rightTop, leftBottom, rightBottom] = keyboard.keys
    leftTop!.labels[0] = '0,0'
    rightTop!.labels[0] = '0,1'
    leftBottom!.labels[0] = '1,0'
    rightBottom!.labels[0] = '1,1'
    drawing.loadExistingAssignments(
      new Map([
        [0, [leftTop!, rightTop!]],
        [1, [leftBottom!, rightBottom!]],
      ]),
      new Map([
        [0, [leftTop!, leftBottom!]],
        [1, [rightTop!, rightBottom!]],
      ]),
    )

    drawing.reindexRowsForKeys([rightTop!, rightBottom!], 2)

    expect(drawing.completedRows.get(0)).toEqual([leftTop])
    expect(drawing.completedRows.get(1)).toEqual([leftBottom])
    expect(drawing.completedRows.get(2)).toEqual([rightTop])
    expect(drawing.completedRows.get(3)).toEqual([rightBottom])
    expect(rightTop!.labels[0]).toBe('2,1')
    expect(rightBottom!.labels[0]).toBe('3,1')
  })
})
