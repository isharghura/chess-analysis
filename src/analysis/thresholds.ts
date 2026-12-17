/**
 * Every tunable number used by move classification, in one place.
 * Losses are in expected points (0–1, i.e. win% / 100) from the mover's view.
 */
export const THRESHOLDS = {
  /** Upper bounds of each loss band. */
  excellent: 0.02,
  good: 0.05,
  inaccuracy: 0.1,
  mistake: 0.2,
  /**
   * Brilliant: near-best move (losing at most this much) that sacrifices at least
   * this much material. 0.05 rather than 0.02: at review depth the engine often
   * ranks chess.com's brilliant sacrifices just below best.
   */
  brilliantMaxLoss: 0.05,
  brilliantMinSacrifice: 2,
  /** Brilliant: mover must not be worse than this afterwards. */
  brilliantMinWinAfter: 0.5,
  /** Brilliant: skip when the mover was already this far ahead (unless it forces mate). */
  brilliantMaxWinBefore: 0.95,
  /** Great: best move whose alternative is at least this much worse. */
  greatGap: 0.1,
  /** Great: outcome bands. Below `losing` is losing, above `winning` is winning. */
  losing: 0.3,
  winning: 0.7,
  /** Miss: opponent's previous move lost at least this much... */
  missOpponentLoss: 0.1,
  /** ...and the mover gave back at least this much of it... */
  missLoss: 0.1,
  /** ...while staying at least this well off (otherwise it's a plain mistake/blunder). */
  missMinWinAfter: 0.4,
} as const
