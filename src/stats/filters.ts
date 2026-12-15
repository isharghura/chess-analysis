import type { TimeClass } from '../db/db'

/** Date ranges and time controls offered by the Stats and Compare filters. */
export const RANGES = [
  { id: 'all', label: 'All time', days: Infinity },
  { id: '365', label: '1 year', days: 365 },
  { id: '90', label: '90 days', days: 90 },
  { id: '30', label: '30 days', days: 30 },
]
export const TIME_CLASSES: TimeClass[] = ['bullet', 'blitz', 'rapid', 'classical', 'daily']
