# Credits

Check Yourself is licensed under the GNU AGPL v3 or later (see `LICENSE`). It builds on these projects and assets:

## Code

| Component | Author | License |
| --- | --- | --- |
| [Stockfish](https://github.com/official-stockfish/Stockfish) via [Stockfish.js](https://github.com/nmrugg/stockfish.js) | The Stockfish developers; Nathan Rugg / Chess.com | GPLv3 |
| [Chessground](https://github.com/lichess-org/chessground) | lichess.org | GPLv3 |
| [chess.js](https://github.com/jhlywa/chess.js) | Jeff Hlywa | BSD-2-Clause |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | Microsoft | MIT |
| React, React Router, Dexie, Zustand, Recharts, Tailwind CSS | their authors | MIT / Apache-2.0 |
| [Lucide](https://lucide.dev) icons | Lucide contributors | ISC |
| [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk), [ws](https://github.com/websockets/ws), [Zod](https://github.com/colinhacks/zod) (coach bridge) | their authors | MIT |

Win-probability and accuracy formulas follow [lichess](https://github.com/lichess-org/lila) (AGPLv3).

## Data

| Data | Source | License |
| --- | --- | --- |
| Opening names (`data/openings/*.tsv`) | [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) | CC0 |
| Opening puzzles (fetched live, one at a time) | [lichess puzzle database](https://database.lichess.org/#puzzles) | Public domain (CC0) |
| Cloud evaluations, endgame tablebase | lichess.org APIs | — |
| Maia-3 human-move models (downloaded at runtime) | [CSSLab, University of Toronto](https://github.com/CSSLab) ([paper](https://openreview.net/forum?id=2ltBRzEHyd)); ONNX export by [bqrio](https://huggingface.co/bqrio/maia3-onnx) | AGPL-3.0 |
| Maia-3 move-vocabulary layout (checked against) | [maia-platform-frontend](https://github.com/CSSLab/maia-platform-frontend) | GPL-3.0 |

## Piece sets (`public/pieces`, from [lila](https://github.com/lichess-org/lila/blob/master/COPYING.md))

| Set | Author | License |
| --- | --- | --- |
| cburnett | Colin M.L. Burnett | GPLv2+ |
| merida | Armando Hernandez Marroquin | GPLv2+ |
| mpchess | Maxime Chupin | GPLv3+ |
| chessnut | Alexis Luengas | Apache 2.0 |
| fantasy, spatial, celtic | Maurizio Monge | MIT |
| pirouetti | pirouetti | AGPLv3+ |
| letter | usolando | AGPLv3+ |
| pixel | therealqtpi | AGPLv3+ |
| shapes | flugsio | CC BY-SA 4.0 |
| rhosgfx | RhosGFX | CC0 1.0 |

Piece sets that lila lists under non-commercial or "freeware" terms are deliberately not included.

## Sounds (`public/sounds`)

| Set | Author | License |
| --- | --- | --- |
| sfx, piano, nes, futuristic | [Enigmahack](https://github.com/Enigmahack) | AGPLv3+ |
| recorded (move, capture, castle) | [PyChess](https://github.com/pychess/pychess) (`sounds/mov2.wav`, `capture2.wav`, `castle.wav`; trimmed, gated and levelled) | GPLv3 |

The Wood, Felt and Marble sets are synthesised in the browser (`src/theme/synth.ts`) and use no recordings.

lichess's default "standard" sound set is not freely licensed, so it is not included.
