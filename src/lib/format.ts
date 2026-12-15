/** Human eval string from White's point of view: "+1.3", "-0.4", "M3", "-M2". */
export function formatEval(e: { cp?: number; mate?: number } | undefined): string {
  if (!e) return ''
  if (e.mate !== undefined) {
    if (Math.abs(e.mate) < 1) return e.mate > 0 ? '1-0' : '0-1'
    return `${e.mate > 0 ? '' : '-'}M${Math.abs(e.mate)}`
  }
  const v = (e.cp ?? 0) / 100
  return `${v > 0 ? '+' : ''}${v.toFixed(Math.abs(v) >= 10 ? 0 : 1)}`
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}

export const pct = (x: number | null | undefined, digits = 1) =>
  x === null || x === undefined ? '–' : `${x.toFixed(digits)}`

/** Axis date labels: days for short spans, months for long ones. */
export const dateTick = (from: number, to: number) => (d: number) =>
  new Date(d).toLocaleDateString(
    undefined,
    to - from < 2 * 86400_000
      ? { hour: 'numeric', minute: '2-digit' }
      : to - from < 90 * 86400_000
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', year: '2-digit' },
  )
