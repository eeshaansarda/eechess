/**
 * The Maia-3 23M half-precision ONNX file that maiachess.com runs, served from
 * its public GPL-3.0 frontend repository and pinned to one commit, with the
 * SHA-256 of its bytes, so it cannot change under us. GitHub's raw host lets
 * other sites fetch it. The bqrio/maia3-onnx copy of "23M" gives share
 * values up to 0.13 away from this file's, so it is not a substitute.
 */
export const MODEL_COMMIT = "391ba4f25f25a2bd3f9ba253f24a1a1c33eee96d";
export const MODEL_URL = `https://raw.githubusercontent.com/CSSLab/maia-platform-frontend/${MODEL_COMMIT}/public/maia3/maia3_simplified.onnx`;
export const MODEL_SHA256 = "47172964fecdc8ee8018e15059dc679baef550766bc7adacec227ada1288624b";
export const MODEL_BYTES = 45683801;
export const MODEL_CACHE = "eechess-maia3";

export interface ModelStorage {
  match(url: string): Promise<Response | undefined>;
  put(url: string, res: Response): Promise<void>;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * The model's bytes: from the cache when present, else downloaded once,
 * checked against its SHA-256 and then cached. A download that fails the
 * check is never cached or used.
 */
export async function loadModelBytes(
  storage: ModelStorage,
  fetchImpl: typeof fetch = fetch,
  onProgress: (loaded: number, total: number) => void = () => {},
  expectedSha = MODEL_SHA256,
): Promise<Uint8Array> {
  const cached = await storage.match(MODEL_URL);
  if (cached) return new Uint8Array(await cached.arrayBuffer());

  const res = await fetchImpl(MODEL_URL);
  if (!res.ok || !res.body) throw new Error(`Maia-3 download failed (HTTP ${res.status}).`);
  const total = Number(res.headers.get("content-length")) || MODEL_BYTES;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress(loaded, total);
  }
  const bytes = new Uint8Array(loaded);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.length;
  }
  if ((await sha256Hex(bytes)) !== expectedSha) throw new Error("The Maia-3 download did not match its expected checksum, so it was discarded.");
  await storage.put(MODEL_URL, new Response(bytes as BufferSource, { headers: { "content-type": "application/octet-stream" } }));
  return bytes;
}

export const cacheStorage = (): ModelStorage => ({
  async match(url) {
    return (await caches.open(MODEL_CACHE)).match(url);
  },
  async put(url, res) {
    await (await caches.open(MODEL_CACHE)).put(url, res);
  },
});
