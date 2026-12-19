import { describe, expect, it } from "vitest";
import { loadModelBytes, MODEL_URL, type ModelStorage } from "./model";

// SHA-256 of the three bytes "abc", from FIPS 180-2's test vectors.
const ABC_SHA = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

function memoryStorage() {
  const map = new Map<string, Uint8Array>();
  const storage: ModelStorage = {
    async match(url) {
      const b = map.get(url);
      return b ? new Response(b as BufferSource) : undefined;
    },
    async put(url, res) {
      map.set(url, new Uint8Array(await res.arrayBuffer()));
    },
  };
  return { map, storage };
}

const serving = (text: string) => {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(url);
    return new Response(text);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
};

describe("fetching the model once", () => {
  it("downloads, checks the hash, caches, and the next load needs no network", async () => {
    const { map, storage } = memoryStorage();
    const net = serving("abc");
    const first = await loadModelBytes(storage, net.fetchImpl, () => {}, ABC_SHA);
    expect(new TextDecoder().decode(first)).toBe("abc");
    expect(map.has(MODEL_URL)).toBe(true);
    const second = await loadModelBytes(storage, net.fetchImpl, () => {}, ABC_SHA);
    expect(new TextDecoder().decode(second)).toBe("abc");
    expect(net.calls).toEqual([MODEL_URL]);
  });

  it("rejects bytes that do not match the expected hash and caches nothing", async () => {
    const { map, storage } = memoryStorage();
    await expect(loadModelBytes(storage, serving("abd").fetchImpl, () => {}, ABC_SHA)).rejects.toThrow(/checksum/);
    expect(map.size).toBe(0);
  });
});
