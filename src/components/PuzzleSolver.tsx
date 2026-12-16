import { Chess } from 'chess.js'
import type { DrawShape } from '@lichess-org/chessground/draw'
import type { Key } from '@lichess-org/chessground/types'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import type { PuzzleRecord } from '../db/db'
import { legalDests, moveToUci, parseUci } from '../lib/chess'
import { isCorrect } from '../puzzles/generate'
import { playSound, soundForSan } from '../theme/sound'
import { Board, type Promotion } from './board/Board'

type Status = 'intro' | 'play' | 'wrong' | 'solved' | 'shown'

/**
 * Solve one puzzle. `onResult` fires once, on the first mistake (false) or on
 * solving it cleanly (true).
 */
export function PuzzleSolver(props: {
  puzzle: PuzzleRecord
  onResult: (success: boolean) => void
  onNext: () => void
  context?: React.ReactNode
}) {
  const { puzzle } = props
  const solverColor = new Chess(puzzle.fen).turn() === 'w' ? 'white' : 'black'
  const [fen, setFen] = useState(puzzle.prevFen ?? puzzle.fen)
  const [lastMove, setLastMove] = useState<[string, string] | undefined>()
  const [step, setStep] = useState(0)
  const [status, setStatus] = useState<Status>(puzzle.prevFen ? 'intro' : 'play')
  const [hint, setHint] = useState(false)
  const reported = useRef(false)
  const timers = useRef<number[]>([])

  const report = (ok: boolean) => {
    if (reported.current) return
    reported.current = true
    props.onResult(ok)
  }

  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms))
  }
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  // Animate the opponent's last move into the puzzle position.
  useEffect(() => {
    if (!puzzle.prevFen || !puzzle.lastMove) return
    later(() => {
      const m = parseUci(puzzle.lastMove!)
      setFen(puzzle.fen)
      setLastMove([m.from, m.to])
      setStatus('play')
      const c = new Chess(puzzle.prevFen)
      try {
        playSound(soundForSan(c.move(m).san))
      } catch {
        /* ignore */
      }
    }, 600)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const chess = useMemo(() => new Chess(fen), [fen])

  const playReply = (afterFen: string, nextStep: number) => {
    const reply = puzzle.solution[nextStep]
    if (!reply) return
    later(() => {
      const c = new Chess(afterFen)
      const mv = c.move(parseUci(reply))
      setFen(c.fen())
      setLastMove([mv.from, mv.to])
      setStep(nextStep + 1)
      playSound(soundForSan(mv.san))
    }, 450)
  }

  const onMove = (from: string, to: string, promotion?: Promotion) => {
    if (status !== 'play' && status !== 'wrong') return
    const c = new Chess(fen)
    let mv
    try {
      mv = c.move({ from, to, promotion: promotion ?? 'q' })
    } catch {
      return
    }
    const uci = moveToUci(mv)
    const expected = puzzle.solution[step]
    if (isCorrect(fen, uci, expected, step === 0 ? puzzle.accept : [])) {
      setFen(c.fen())
      setLastMove([mv.from, mv.to])
      setHint(false)
      playSound(soundForSan(mv.san))
      const done = step + 1 >= puzzle.solution.length || c.isCheckmate() || uci !== expected
      if (done) {
        setStatus('solved')
        later(() => playSound('correct'), 150)
        report(true)
      } else {
        setStatus('play')
        playReply(c.fen(), step + 1)
      }
    } else {
      playSound('error')
      setStatus('wrong')
      report(false)
      // Show the wrong move briefly, then take it back.
      setFen(c.fen())
      setLastMove([mv.from, mv.to])
      later(() => {
        setFen(fen)
        setLastMove(undefined)
      }, 500)
    }
  }

  const showSolution = () => {
    report(false)
    setStatus('shown')
    let f = fen
    puzzle.solution.slice(step).forEach((u, i) => {
      later(() => {
        const c = new Chess(f)
        const mv = c.move(parseUci(u))
        f = c.fen()
        setFen(f)
        setLastMove([mv.from, mv.to])
        playSound(soundForSan(mv.san))
      }, 500 * (i + 1))
    })
  }

  const expected = puzzle.solution[step]
  const highlights = new Map<string, string>()
  if (hint && expected) highlights.set(parseUci(expected).from, 'hint')
  const shapes: DrawShape[] = []
  if (status === 'wrong' && lastMove) shapes.push({ orig: lastMove[1] as Key, brush: 'red' })

  const canMove = status === 'play' || status === 'wrong'
  const turnColor = chess.turn() === 'w' ? 'white' : 'black'

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="mx-auto w-full" style={{ maxWidth: 'min(100%, calc(100dvh - 140px))' }}>
        <Board
          fen={fen}
          orientation={solverColor}
          lastMove={lastMove}
          check={chess.inCheck()}
          turnColor={turnColor}
          dests={canMove && turnColor === solverColor ? legalDests(chess) : undefined}
          onMove={onMove}
          highlights={highlights}
          shapes={shapes}
        />
      </div>
      <div className="card flex flex-col gap-4 p-4">
        <div className="flex items-center gap-3">
          <span className={`h-8 w-8 rounded-md ring-1 ring-black/20 ${solverColor === 'white' ? 'bg-white' : 'bg-stone-800'}`} />
          <div>
            <div className="font-semibold">
              {status === 'solved' ? 'Solved!' : status === 'shown' ? 'Solution' : `Find the best move for ${solverColor}`}
            </div>
            <div className="text-xs text-stone-500">
              {puzzle.rating ? `Rating ${puzzle.rating} · ` : ''}
              {puzzle.themes?.slice(0, 3).join(', ')}
            </div>
          </div>
        </div>
        {props.context}
        {status === 'wrong' && <div className="rounded-md bg-[#ca3431]/10 p-2 text-sm text-[#ca3431]">That's not it. Try again.</div>}
        {status === 'solved' && (
          <div className="rounded-md bg-[#81b64c]/15 p-2 text-sm font-medium text-[#81b64c]">
            {reported.current ? 'Nice work.' : 'Correct.'}
          </div>
        )}
        <div className="mt-auto flex flex-wrap gap-2">
          {(status === 'play' || status === 'wrong') && (
            <>
              <button className="btn-ghost flex-1" onClick={() => setHint(true)} disabled={hint}>
                Hint
              </button>
              <button className="btn-ghost flex-1" onClick={showSolution}>
                Show solution
              </button>
            </>
          )}
          {(status === 'solved' || status === 'shown') && (
            <button className="btn-primary flex-1" onClick={props.onNext}>
              Next puzzle →
            </button>
          )}
          {status === 'intro' && <div className="text-sm text-stone-500">Get ready…</div>}
        </div>
        {puzzle.gameId &&
          (puzzle.gameId.startsWith('http') ? (
            <a href={puzzle.gameId} target="_blank" rel="noreferrer" className="text-xs text-stone-500 underline">
              View on lichess
            </a>
          ) : (
            <Link
              to={`/review/${encodeURIComponent(puzzle.gameId)}?ply=${Number(puzzle.id.split(':').pop()) - 1}`}
              className="text-xs text-stone-500 underline"
            >
              Open the game this came from
            </Link>
          ))}
      </div>
    </div>
  )
}
