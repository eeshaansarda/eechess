import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Chess, type Square } from "chess.js";
import { Chessboard } from "react-chessboard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IdbCoachStore } from "@/coach/idbStore";
import { DEFAULT_SETTINGS, parseSnapshot, type CoachStore } from "@/coach/store";
import { analysePending, clusterBy, importChesscomArchiveText, importGames, PHASES } from "@/coach/service";
import { buildQueue, newDrillState, recordAttempt } from "@/coach/scheduler";
import type { CoachGame, CoachSettings, DrillState, Mistake } from "@/coach/types";

type Tab = "drill" | "patterns" | "data";

const board = {
  customDarkSquareStyle: { backgroundColor: "#475569" },
  customLightSquareStyle: { backgroundColor: "#94a3b8" },
};

export default function Coach() {
  const store = useMemo<CoachStore>(() => new IdbCoachStore(), []);
  const [tab, setTab] = useState<Tab>("drill");
  const [settings, setSettings] = useState<CoachSettings>(DEFAULT_SETTINGS);
  const [games, setGames] = useState<CoachGame[]>([]);
  const [mistakes, setMistakes] = useState<Mistake[]>([]);
  const [drills, setDrills] = useState<Map<string, DrillState>>(new Map());
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    setSettings(await store.getSettings());
    setGames(await store.getGames());
    setMistakes(await store.getMistakes());
    setDrills(new Map((await store.getDrills()).map((d) => [d.mistakeId, d])));
  }, [store]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function analyseAll(prefix: string) {
    const { WorkerEngine } = await import("@/coach/engine");
    const engine = new WorkerEngine();
    try {
      return await analysePending(store, engine, (d, t) => setStatus(`${prefix} Analysed ${d} of ${t} games…`));
    } finally {
      engine.terminate();
    }
  }

  async function importAndAnalyse() {
    setBusy(true);
    try {
      await store.saveSettings(settings);
      const { added, errors } = await importGames(store, fetch, setStatus);
      const prefix = `Imported ${added} new games.${errors.length ? ` ${errors.join(" ")}` : ""}`;
      setStatus(`${prefix} Analysing…`);
      const found = await analyseAll(prefix);
      setStatus(`${prefix} Found ${found} new mistakes.`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      await reload();
    }
  }

  async function importArchive(file: File) {
    setBusy(true);
    try {
      await store.saveSettings(settings);
      const added = await importChesscomArchiveText(store, await file.text(), settings.chesscomUsername.trim());
      const prefix = `Imported ${added} new chess.com games.`;
      const found = await analyseAll(prefix);
      setStatus(`${prefix} Found ${found} new mistakes.`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      await reload();
    }
  }

  return (
    <div className="min-h-svh bg-slate-900 p-4 text-white md:p-8">
      <div className="mx-auto max-w-5xl">
        <div className="flex items-center justify-between">
          <h1 className="text-3xl font-bold tracking-tight">Coach</h1>
          <Link to="/" className="text-slate-300 underline">Home</Link>
        </div>
        <div className="mt-4 flex gap-2">
          {(["drill", "patterns", "data"] as Tab[]).map((t) => (
            <Button key={t} variant={tab === t ? "secondary" : "ghost"} onClick={() => setTab(t)}>
              {t === "drill" ? "Drill" : t === "patterns" ? "Patterns" : "Games & data"}
            </Button>
          ))}
        </div>
        <p className="mt-2 text-sm text-slate-400">
          {games.length} games, {mistakes.length} mistakes. Everything is stored in this browser only.
        </p>
        <div className="mt-6">
          {tab === "drill" && <Drill mistakes={mistakes} games={games} drills={drills} store={store} onChange={reload} />}
          {tab === "patterns" && <Patterns mistakes={mistakes} />}
          {tab === "data" && (
            <DataPanel store={store} settings={settings} setSettings={setSettings} status={status} busy={busy} onImport={importAndAnalyse} onArchive={importArchive} onChange={reload} setStatus={setStatus} />
          )}
        </div>
      </div>
    </div>
  );
}

function Drill({ mistakes, games, drills, store, onChange }: { mistakes: Mistake[]; games: CoachGame[]; drills: Map<string, DrillState>; store: CoachStore; onChange: () => Promise<void> }) {
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const queue = useMemo(() => buildQueue(mistakes, drills, new Date()), [mistakes, drills]);
  const current = queue.find((m) => !skipped.has(m.id));
  if (!current) {
    return <p className="text-slate-300">{mistakes.length ? "Nothing due today. Come back tomorrow." : "No mistakes yet. Add your usernames under Games & data and import."}</p>;
  }
  const game = games.find((g) => g.key === current.gameKey);
  return (
    <DrillCard
      key={current.id}
      mistake={current}
      game={game}
      remaining={queue.length}
      onFinish={async (firstTry) => {
        const base = drills.get(current.id) ?? newDrillState(current.id, new Date());
        await store.putDrill(recordAttempt(base, firstTry, new Date()));
        await onChange();
      }}
      onSkip={() => setSkipped(new Set(skipped).add(current.id))}
    />
  );
}

function DrillCard({ mistake, game, remaining, onFinish, onSkip }: { mistake: Mistake; game?: CoachGame; remaining: number; onFinish: (firstTry: boolean) => Promise<void>; onSkip: () => void }) {
  const [fen, setFen] = useState(mistake.fen);
  const [wrongs, setWrongs] = useState(0);
  const [solved, setSolved] = useState(false);
  const [message, setMessage] = useState("");
  const recorded = useRef(false);

  function onDrop(from: Square, to: Square): boolean {
    if (solved) return false;
    const chess = new Chess(mistake.fen);
    let move;
    try {
      move = chess.move({ from, to, promotion: "q" });
    } catch {
      return false;
    }
    if (move.san === mistake.bestSan) {
      setFen(chess.fen());
      setSolved(true);
      setMessage(`Correct: ${mistake.line.join(" ")}`);
      if (!recorded.current) {
        recorded.current = true;
        void onFinish(wrongs === 0);
      }
      return true;
    }
    setWrongs(wrongs + 1);
    const wrong = chess.fen();
    setFen(wrong);
    setMessage(mistake.punishSan && move.san === mistake.playedSan ? `${move.san} is what you played in the game; ${mistake.punishSan} punishes it. Try again.` : mistake.punishSan ? `${move.san} is not it. Try again.` : `${move.san} is not it. Try again.`);
    setTimeout(() => setFen(mistake.fen), 1200);
    return true;
  }

  return (
    <div className="grid gap-8 md:grid-cols-2">
      <Chessboard position={fen} onPieceDrop={onDrop} boardOrientation={mistake.playerColor === "b" ? "black" : "white"} arePiecesDraggable={!solved} {...board} />
      <div className="flex flex-col gap-3">
        <p className="text-slate-400">{remaining} left today · {mistake.severity} · {mistake.phase} · {mistake.opening}</p>
        <p className="text-xl">Find a better move for {mistake.playerColor === "w" ? "White" : "Black"}.</p>
        <p className="min-h-12 text-slate-200">{message}</p>
        {solved && game && (
          <a className="text-sky-300 underline" href={`${game.url}#${mistake.ply + 1}`} target="_blank" rel="noreferrer">Open the original game</a>
        )}
        {solved ? (
          <Button onClick={onSkip}>Next position</Button>
        ) : (
          <Button variant="ghost" onClick={onSkip}>Skip for now</Button>
        )}
      </div>
    </div>
  );
}

function Patterns({ mistakes }: { mistakes: Mistake[] }) {
  if (!mistakes.length) return <p className="text-slate-300">No mistakes analysed yet.</p>;
  const byPhase = clusterBy(mistakes, (m) => m.phase).sort((a, b) => PHASES.indexOf(a.label as never) - PHASES.indexOf(b.label as never));
  const byOpening = clusterBy(mistakes, (m) => m.opening).slice(0, 10);
  const max = Math.max(...byOpening.map((c) => c.mistakes), ...byPhase.map((c) => c.mistakes));
  const Bars = ({ rows }: { rows: ReturnType<typeof clusterBy> }) => (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={r.label} className="grid grid-cols-[14rem_1fr_6rem] items-center gap-3 text-sm">
          <span className="truncate capitalize">{r.label}</span>
          <span className="h-3 rounded bg-slate-800"><span className="block h-3 rounded bg-sky-400" style={{ width: `${(r.mistakes / max) * 100}%` }} /></span>
          <span className="text-slate-300">{r.mistakes} ({r.blunders} blunders)</span>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="flex flex-col gap-8">
      <section><h2 className="mb-3 text-xl font-semibold">By game phase</h2><Bars rows={byPhase} /></section>
      <section><h2 className="mb-3 text-xl font-semibold">By opening (top 10)</h2><Bars rows={byOpening} /></section>
    </div>
  );
}

function DataPanel({ store, settings, setSettings, status, busy, onImport, onArchive, onChange, setStatus }: { store: CoachStore; settings: CoachSettings; setSettings: (s: CoachSettings) => void; status: string; busy: boolean; onImport: () => void; onArchive: (f: File) => void; onChange: () => Promise<void>; setStatus: (s: string) => void }) {
  async function exportFile() {
    const blob = new Blob([JSON.stringify(await store.exportAll())], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `eechess-coach-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  async function importFile(file: File) {
    try {
      await store.importAll(parseSnapshot(await file.text()));
      setStatus("Imported coach data from file.");
      await onChange();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <div className="flex max-w-md flex-col gap-4">
      <label className="flex flex-col gap-1">Lichess username
        <Input value={settings.lichessUsername} onChange={(e) => setSettings({ ...settings, lichessUsername: e.target.value })} />
      </label>
      <label className="flex flex-col gap-1">chess.com username
        <Input value={settings.chesscomUsername} onChange={(e) => setSettings({ ...settings, chesscomUsername: e.target.value })} />
      </label>
      <label className="flex flex-col gap-1">Games to fetch per site
        <Input type="number" min={1} max={300} value={settings.maxGamesPerImport} onChange={(e) => setSettings({ ...settings, maxGamesPerImport: Math.max(1, Number(e.target.value) || 1) })} />
      </label>
      <Button disabled={busy} onClick={onImport}>{busy ? "Working…" : "Import and analyse"}</Button>
      <p className="min-h-6 text-slate-300">{status}</p>
      <label className="text-sm text-slate-300">If chess.com refuses the request, save a month from <span className="font-mono">api.chess.com/pub/player/NAME/games/YYYY/MM</span> and import it here:
        <input type="file" accept="application/json" disabled={busy} className="mt-1 block text-sm" onChange={(e) => e.target.files?.[0] && onArchive(e.target.files[0])} />
      </label>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={exportFile}>Export all data</Button>
        <label className="inline-flex cursor-pointer items-center rounded-md bg-slate-700 px-4 text-sm">
          Import file
          <input type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
        </label>
      </div>
      <p className="text-xs text-slate-400">Browser storage can be cleared, so export now and then. Analysis uses Stockfish (stockfish.js, GPL-3.0); review timing uses ts-fsrs.</p>
    </div>
  );
}
