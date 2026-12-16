// Vercel function: same-origin proxy for chess.com's public game archives.
// Only player archive paths are allowed, so this can't be used as an open proxy.
// Routed from /api/chesscom/* by the rewrite in vercel.json.
const ALLOWED = /^player\/[A-Za-z0-9_-]{1,40}\/games\/(archives|\d{4}\/\d{2})$/

export async function GET(req: Request): Promise<Response> {
  const path = new URL(req.url).searchParams.get('path') ?? ''
  if (!ALLOWED.test(path)) return new Response('Not allowed', { status: 400 })
  const upstream = await fetch(`https://api.chess.com/pub/${path}`, {
    headers: { 'User-Agent': 'Check Yourself chess analysis (open-source, self-hosted)' },
  })
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': path.endsWith('archives') ? 'public, max-age=300' : 'public, max-age=600',
    },
  })
}

