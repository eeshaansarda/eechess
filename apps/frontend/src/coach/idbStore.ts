import { DEFAULT_SETTINGS, mergeDrill, type CoachStore } from "./store";
import type { CoachGame, CoachSettings, CoachSnapshot, DrillState, Mistake, Site } from "./types";

const DB = "eechess-coach";
type StoreName = "games" | "mistakes" | "drills" | "meta";

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

export class IdbCoachStore implements CoachStore {
  private db: Promise<IDBDatabase>;

  constructor(factory: IDBFactory = indexedDB, name = DB) {
    this.db = new Promise((resolve, reject) => {
      const open = factory.open(name, 1);
      open.onupgradeneeded = () => {
        const db = open.result;
        db.createObjectStore("games", { keyPath: "key" });
        db.createObjectStore("mistakes", { keyPath: "id" });
        db.createObjectStore("drills", { keyPath: "mistakeId" });
        db.createObjectStore("meta");
      };
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
  }

  private async tx(stores: StoreName[], mode: IDBTransactionMode) {
    const tx = (await this.db).transaction(stores, mode);
    return tx;
  }

  private async all<T>(store: StoreName): Promise<T[]> {
    const tx = await this.tx([store], "readonly");
    return req(tx.objectStore(store).getAll());
  }

  async getSettings(): Promise<CoachSettings> {
    const tx = await this.tx(["meta"], "readonly");
    return { ...DEFAULT_SETTINGS, ...((await req(tx.objectStore("meta").get("settings"))) ?? {}) };
  }

  async saveSettings(s: CoachSettings) {
    const tx = await this.tx(["meta"], "readwrite");
    tx.objectStore("meta").put(s, "settings");
    await done(tx);
  }

  async addGames(games: CoachGame[]) {
    const tx = await this.tx(["games"], "readwrite");
    const store = tx.objectStore("games");
    let added = 0;
    for (const g of games) {
      if (await req(store.getKey(g.key)) === undefined) {
        store.put(g);
        added++;
      }
    }
    await done(tx);
    return added;
  }

  getGames() {
    return this.all<CoachGame>("games");
  }

  async markAnalysed(gameKey: string, at: number) {
    const tx = await this.tx(["games"], "readwrite");
    const store = tx.objectStore("games");
    const g: CoachGame | undefined = await req(store.get(gameKey));
    if (g) store.put({ ...g, analysedAt: at });
    await done(tx);
  }

  async addMistakes(m: Mistake[]) {
    const tx = await this.tx(["mistakes"], "readwrite");
    for (const x of m) tx.objectStore("mistakes").put(x);
    await done(tx);
  }

  getMistakes() {
    return this.all<Mistake>("mistakes");
  }

  getDrills() {
    return this.all<DrillState>("drills");
  }

  async putDrill(d: DrillState) {
    const tx = await this.tx(["drills"], "readwrite");
    tx.objectStore("drills").put(d);
    await done(tx);
  }

  async getCursor(site: Site) {
    const tx = await this.tx(["meta"], "readonly");
    return req(tx.objectStore("meta").get(`cursor:${site}`));
  }

  async setCursor(site: Site, playedAt: number) {
    const tx = await this.tx(["meta"], "readwrite");
    tx.objectStore("meta").put(playedAt, `cursor:${site}`);
    await done(tx);
  }

  async exportAll(): Promise<CoachSnapshot> {
    return {
      format: "eechess-coach",
      version: 1,
      exportedAt: Date.now(),
      settings: await this.getSettings(),
      games: await this.getGames(),
      mistakes: await this.getMistakes(),
      drills: await this.getDrills(),
      cursors: { lichess: await this.getCursor("lichess"), chesscom: await this.getCursor("chesscom") },
    };
  }

  async importAll(s: CoachSnapshot) {
    await this.saveSettings({ ...DEFAULT_SETTINGS, ...s.settings });
    const have = await this.getGames();
    const analysed = new Map(have.map((g) => [g.key, g.analysedAt]));
    const existing = new Map((await this.getDrills()).map((d) => [d.mistakeId, d]));
    const tx = await this.tx(["games", "mistakes", "drills", "meta"], "readwrite");
    for (const g of s.games) {
      const prev = analysed.get(g.key);
      tx.objectStore("games").put({ ...g, analysedAt: g.analysedAt ?? prev ?? null });
    }
    for (const m of s.mistakes) tx.objectStore("mistakes").put(m);
    for (const d of s.drills) {
      const cur = existing.get(d.mistakeId);
      tx.objectStore("drills").put(cur ? mergeDrill(cur, d) : d);
    }
    for (const site of ["lichess", "chesscom"] as const) {
      const c = s.cursors?.[site];
      if (c !== undefined) tx.objectStore("meta").put(c, `cursor:${site}`);
    }
    await done(tx);
  }
}
