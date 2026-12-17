// Morphy vs Duke Karl / Count Isouard, Paris 1858 ("the Opera Game").
export const OPERA =
  '1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0'

// A 2026 blitz game: 12...Qf5! leaves the d8 rook to Bxd8 when 12...f6 would have
// blocked the bishop. A depth-12 search ranks f6 first; from depth 14 on, Qf5 is best.
export const QF5_GAME =
  '1. c4 e5 2. g3 Nc6 3. Bg2 Nf6 4. d3 Bc5 5. Nf3 d6 6. O-O Be6 7. Nc3 Qd7 8. Re1 O-O-O 9. Bg5 h5 10. Nd2 Bh3 11. Bh1 Ng4 12. Nde4 Qf5 13. e3 f6 0-1'
