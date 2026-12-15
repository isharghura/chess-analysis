import type { EngineLine } from './types'

/** Parse a UCI `info` line that carries a principal variation. */
export function parseInfo(line: string): EngineLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ')) return null
  const tokens = line.split(' ')
  let depth = 0
  let multipv = 1
  let cp: number | undefined
  let mate: number | undefined
  let bound = false
  let pv: string[] = []
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === 'depth') depth = Number(tokens[++i])
    else if (t === 'multipv') multipv = Number(tokens[++i])
    else if (t === 'score') {
      const kind = tokens[++i]
      const val = Number(tokens[++i])
      if (kind === 'cp') cp = val
      else if (kind === 'mate') mate = val
      if (tokens[i + 1] === 'lowerbound' || tokens[i + 1] === 'upperbound') bound = true
    } else if (t === 'pv') {
      pv = tokens.slice(i + 1)
      break
    }
  }
  if (bound || pv.length === 0 || (cp === undefined && mate === undefined)) return null
  return { depth, multipv, score: mate !== undefined ? { mate } : { cp }, pv }
}
