import { Chess } from 'chess.js'
import { parseUci } from '../lib/chess'

/**
 * The analysis board's moves: a tree with side branches. A node's id is the path
 * of moves to it ("e2e4 e7e5"), so it never changes and the root's is "". Each
 * node's first child is its main continuation; the rest are side branches.
 */
export interface TreeNode {
  id: string
  uci: string
  san: string
  /** The position after this move. */
  fen: string
  from: string
  to: string
  /** Moves from the start position: 1 for the first move. */
  ply: number
  children: string[]
}

export interface MoveTree {
  startFen: string
  nodes: Map<string, TreeNode>
}

export const ROOT = ''

export function newTree(startFen: string): MoveTree {
  const root: TreeNode = { id: ROOT, uci: '', san: '', fen: startFen, from: '', to: '', ply: 0, children: [] }
  return { startFen, nodes: new Map([[ROOT, root]]) }
}

export const parentOf = (id: string) => (id.includes(' ') ? id.slice(0, id.lastIndexOf(' ')) : ROOT)

/** Play `uci` after node `at`. An existing move is reused (the tree is unchanged); an illegal one gives null. */
export function addMove(tree: MoveTree, at: string, uci: string): { tree: MoveTree; id: string } | null {
  const parent = tree.nodes.get(at)
  if (!parent) return null
  const id = at === ROOT ? uci : `${at} ${uci}`
  if (tree.nodes.has(id)) return { tree, id }
  let move
  try {
    const c = new Chess(parent.fen)
    move = c.move(parseUci(uci))
    const nodes = new Map(tree.nodes)
    nodes.set(at, { ...parent, children: [...parent.children, id] })
    nodes.set(id, { id, uci, san: move.san, fen: c.fen(), from: move.from, to: move.to, ply: parent.ply + 1, children: [] })
    return { tree: { ...tree, nodes }, id }
  } catch {
    return null
  }
}

/** Play several moves in a row after `at`, as far as they are legal. Returns the ids added. */
export function addLine(tree: MoveTree, at: string, ucis: string[]): { tree: MoveTree; ids: string[] } {
  const ids: string[] = []
  for (const u of ucis) {
    const r = addMove(tree, at, u)
    if (!r) break
    tree = r.tree
    at = r.id
    ids.push(r.id)
  }
  return { tree, ids }
}

/** The ids of the moves leading to `id`, first move first (the root is left out). */
export function pathTo(id: string): string[] {
  if (id === ROOT) return []
  const parts = id.split(' ')
  return parts.map((_, i) => parts.slice(0, i + 1).join(' '))
}

/** The line `id` is on: the moves leading to it, then its main continuation to the end. */
export function lineThrough(tree: MoveTree, id: string): string[] {
  const line = pathTo(id)
  let n = tree.nodes.get(id)
  while (n && n.children.length) {
    line.push(n.children[0])
    n = tree.nodes.get(n.children[0])
  }
  return line
}

/** Is every move leading to `id` its parent's main continuation? */
export function onMainLine(tree: MoveTree, id: string): boolean {
  return pathTo(id).every((p) => tree.nodes.get(parentOf(p))?.children[0] === p)
}

/** Remove a move and everything after it. */
export function deleteMove(tree: MoveTree, id: string): MoveTree {
  if (id === ROOT || !tree.nodes.has(id)) return tree
  const nodes = new Map(tree.nodes)
  for (const k of tree.nodes.keys()) if (k === id || k.startsWith(`${id} `)) nodes.delete(k)
  const parent = nodes.get(parentOf(id))!
  nodes.set(parent.id, { ...parent, children: parent.children.filter((c) => c !== id) })
  return { ...tree, nodes }
}

/** Make the line through `id` the main line: every move on the way becomes its parent's first choice. */
export function promote(tree: MoveTree, id: string): MoveTree {
  const nodes = new Map(tree.nodes)
  for (const p of pathTo(id)) {
    const parent = nodes.get(parentOf(p))!
    if (parent.children[0] !== p) nodes.set(parent.id, { ...parent, children: [p, ...parent.children.filter((c) => c !== p)] })
  }
  return { ...tree, nodes }
}

/**
 * The moves as text for the URL, like a PGN with side branches in brackets after
 * the move they replace: "e2e4,e7e5,(c7c5,g1f3),g1f3".
 */
export function serializeTree(tree: MoveTree): string {
  const tokens: string[] = []
  const after = (id: string) => {
    let n = tree.nodes.get(id)!
    while (n.children.length) {
      const [main, ...alts] = n.children
      tokens.push(tree.nodes.get(main)!.uci)
      for (const a of alts) {
        tokens.push('(', tree.nodes.get(a)!.uci)
        after(a)
        tokens.push(')')
      }
      n = tree.nodes.get(main)!
    }
  }
  after(ROOT)
  return tokens.join(',').replaceAll('(,', '(').replaceAll(',)', ')')
}

/** Read `serializeTree`'s text back (any separators will do). Moves that aren't legal are dropped with what follows them. */
export function parseTree(startFen: string, text: string): MoveTree {
  let tree = newTree(startFen)
  const tokens = text.match(/[a-h][1-8][a-h][1-8][qrbn]?|\(|\)/g) ?? []
  let at = ROOT
  let last: string | null = null
  const stack: { at: string; last: string | null }[] = []
  // While set, skipping the rest of a branch (from this bracket depth) after an illegal move.
  let deadFrom: number | null = null
  for (const t of tokens) {
    if (t === '(') {
      stack.push({ at, last })
      if (deadFrom === null) {
        // A branch replaces the move before it.
        if (last === null) deadFrom = stack.length
        else at = parentOf(last)
        last = null
      }
    } else if (t === ')') {
      if (stack.length === 0) break
      if (deadFrom !== null && stack.length <= deadFrom) deadFrom = null
      ;({ at, last } = stack.pop()!)
    } else if (deadFrom === null) {
      const r = addMove(tree, at, t)
      if (!r) {
        if (stack.length === 0) break
        deadFrom = stack.length
        continue
      }
      tree = r.tree
      at = last = r.id
    }
  }
  return tree
}
