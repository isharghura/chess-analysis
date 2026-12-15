/**
 * Maia-3 ONNX exports (AGPL-3.0, weights by CSSLab, ONNX conversion by bqrio),
 * pinned to a revision so the bytes never change under a cached copy.
 * Hugging Face's CDN answers with `Access-Control-Allow-Origin: *`, so the
 * model can be fetched from a cross-origin-isolated page.
 */
const REVISION = '923df9a2e9396b54a09b168bb858ebbd5e5b76bc'
const base = `https://huggingface.co/bqrio/maia3-onnx/resolve/${REVISION}`

export type MaiaModel = 'small' | 'large'

export const MAIA_MODELS: Record<MaiaModel, { label: string; detail: string; url: string; bytes: number }> = {
  small: {
    label: 'Maia-3 Small',
    detail: '5M parameters, 10.8 MB download',
    url: `${base}/maia3-5m.fp16.onnx`,
    bytes: 10_755_531,
  },
  large: {
    label: 'Maia-3 Large',
    detail: '23M parameters, 45.8 MB download, a little more human-like',
    url: `${base}/maia3-23m.fp16.onnx`,
    bytes: 45_790_054,
  },
}

/** Cache Storage bucket holding downloaded models (shared by page and worker). */
export const MAIA_CACHE = 'maia-models-v1'
