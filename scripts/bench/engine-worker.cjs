// One single-threaded Stockfish (the app's "lite" net) per worker thread, for the
// classification benchmark. Receives { id, fen, depth, multiPv }, replies with the
// raw UCI lines of that search; the caller parses them.
const { parentPort } = require('node:worker_threads')

let lines = []
let pending = null
const queue = []
const sf = require('stockfish')('lite-single', (line) => {
  if (!pending) return
  lines.push(line)
  if (line.startsWith('bestmove')) {
    parentPort.postMessage({ id: pending.id, lines })
    pending = null
    next()
  }
})

function next() {
  if (pending || queue.length === 0) return
  pending = queue.shift()
  lines = []
  // A fresh hash for every search, so a rerun gives the same evals.
  sf.processCommand('ucinewgame')
  sf.processCommand(`setoption name MultiPV value ${pending.multiPv}`)
  sf.processCommand(`position fen ${pending.fen}`)
  sf.processCommand(`go depth ${pending.depth}`)
}

parentPort.on('message', (job) => {
  queue.push(job)
  next()
})
