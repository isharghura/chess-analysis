import { describe, expect, it } from 'vitest'
import { START_FEN } from '../lib/chess'
import { addLine, addMove, deleteMove, lineThrough, newTree, onMainLine, parseTree, promote, ROOT, serializeTree } from './moveTree'

const sans = (t: ReturnType<typeof newTree>, ids: string[]) => ids.map((id) => t.nodes.get(id)!.san)

describe('move tree', () => {
  // 1. e4 e5 (1... c5 2. Nf3 (2. Nc3) d6) 2. Nf3
  const build = () => {
    let t = addLine(newTree(START_FEN), ROOT, ['e2e4', 'e7e5', 'g1f3']).tree
    t = addLine(t, 'e2e4', ['c7c5', 'g1f3', 'd7d6']).tree
    t = addMove(t, 'e2e4 c7c5', 'b1c3')!.tree
    return t
  }

  it('adds moves as branches, reusing existing ones and refusing illegal ones', () => {
    const t = build()
    expect(t.nodes.get('e2e4')!.children).toEqual(['e2e4 e7e5', 'e2e4 c7c5'])
    expect(addMove(t, 'e2e4', 'c7c5')).toEqual({ tree: t, id: 'e2e4 c7c5' })
    expect(addMove(t, 'e2e4', 'e2e4')).toBeNull()
    expect(t.nodes.get('e2e4 c7c5 b1c3')!.ply).toBe(3)
  })

  it('follows lines and knows the main line', () => {
    const t = build()
    expect(sans(t, lineThrough(t, 'e2e4'))).toEqual(['e4', 'e5', 'Nf3'])
    expect(sans(t, lineThrough(t, 'e2e4 c7c5'))).toEqual(['e4', 'c5', 'Nf3', 'd6'])
    expect(sans(t, lineThrough(t, 'e2e4 c7c5 b1c3'))).toEqual(['e4', 'c5', 'Nc3'])
    expect(onMainLine(t, 'e2e4 e7e5 g1f3')).toBe(true)
    expect(onMainLine(t, 'e2e4 c7c5 g1f3')).toBe(false)
  })

  it('promotes a branch to the main line and deletes moves with what follows', () => {
    const t = promote(build(), 'e2e4 c7c5 b1c3')
    expect(sans(t, lineThrough(t, ROOT))).toEqual(['e4', 'c5', 'Nc3'])
    expect(t.nodes.get('e2e4 c7c5')!.children).toEqual(['e2e4 c7c5 b1c3', 'e2e4 c7c5 g1f3'])
    const d = deleteMove(t, 'e2e4 c7c5')
    expect([...d.nodes.keys()].filter((k) => k.includes('c7c5'))).toEqual([])
    expect(sans(d, lineThrough(d, ROOT))).toEqual(['e4', 'e5', 'Nf3'])
  })

  it('writes the tree for the URL and reads it back', () => {
    const t = build()
    const text = serializeTree(t)
    expect(text).toBe('e2e4,e7e5,(c7c5,g1f3,(b1c3),d7d6),g1f3')
    const back = parseTree(START_FEN, text)
    expect(serializeTree(back)).toBe(text)
    expect([...back.nodes.keys()].sort()).toEqual([...t.nodes.keys()].sort())
    // Plain lists of moves (the old links) still read as one line.
    expect(sans(back, lineThrough(parseTree(START_FEN, 'e2e4,e7e5'), ROOT))).toEqual(['e4', 'e5'])
    // An illegal move drops the rest of its branch only.
    const bad = parseTree(START_FEN, 'e2e4,e7e5,(e7e4,c7c5,(d7d5)),g1f3')
    expect(serializeTree(bad)).toBe('e2e4,e7e5,g1f3')
  })
})
