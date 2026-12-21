import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Chess, type PieceSymbol, type Square } from "chess.js";
import { Chessboard as StaticBoard } from "react-chessboard";
import Chessboard from "@/components/Chessboard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IdbCoachStore } from "@/coach/idbStore";
import { DEFAULT_SETTINGS, parseSnapshot, type CoachStore } from "@/coach/store";
import { analysePending, clusterBy, importChesscomArchiveText, importGames, PHASES, scoreMistakes } from "@/coach/service";
import { ANALYSIS_DEPTH } from "@/coach/analyse";
import { assessMove } from "@/coach/drillAnalysis";
import { explainAttempt, legalPromotion, savedLine, teachMove, type Lesson } from "@/coach/drillExplanation";
import { clampRating, groupOf, isScoredFor, ratingWindow, resolvePlayerRating, WINDOW_BELOW } from "@/coach/maia/findability";
import { buildQueue, newDrillState, outOfReach, recordAttempt } from "@/coach/scheduler";
import { advanceSession, startSession, type Session } from "@/coach/session";
import type { CoachGame, CoachSettings, DrillState, Mistake } from "@/coach/types";

type Tab = "drill" | "ideas" | "patterns" | "data";

const board = {
  customDarkSquareStyle: { backgroundColor: "var(--tile-dark)" },
  customLightSquareStyle: { backgroundColor: "var(--tile-light)" },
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
  const [loaded, setLoaded] = useState(false);
  const [source, setSource] = useState<"lichess" | "chesscom">("lichess");
  const [missed, setMissed] = useState<Set<string>>(new Set());

  const playerRating = useMemo(() => resolvePlayerRating(settings, games), [settings, games]);

  const reload = useCallback(async () => {
    setSettings(await store.getSettings());
    setGames(await store.getGames());
    setMistakes(await store.getMistakes());
    setDrills(new Map((await store.getDrills()).map((d) => [d.mistakeId, d])));
    setLoaded(true);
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

  /** Scores every drill Maia-3 has not yet judged for this rating; a failure leaves drills usable, unscored. */
  async function scoreAll(prefix: string): Promise<string> {
    const saved = await store.getSettings();
    const rating = resolvePlayerRating(saved, await store.getGames());
    if (!saved.useMaia || rating === null) return "";
    if ((await store.getMistakes()).every((m) => isScoredFor(m, rating))) return "";
    const { WorkerMaia } = await import("@/coach/maia/client");
    const maia = new WorkerMaia();
    let stockfish: { terminate(): void } | null = null;
    try {
      setStatus(`${prefix} Loading Maia-3 (first time downloads about 46 MB)…`);
      await maia.load((loaded, total) => setStatus(`${prefix} Downloading Maia-3: ${Math.round((loaded / total) * 100)}%`));
      const { WorkerEngine } = await import("@/coach/engine");
      const n = await scoreMistakes(store, rating, maia, () => {
        const e = new WorkerEngine();
        stockfish = e;
        return e;
      }, ANALYSIS_DEPTH, (d, t) => setStatus(`${prefix} Scoring drills with Maia-3: ${d} of ${t}…`));
      return n ? ` Scored ${n} drills for rating ${rating}.` : "";
    } catch (e) {
      return ` Maia-3 scoring failed, so drills use the plain order: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      (stockfish as { terminate(): void } | null)?.terminate();
      maia.terminate();
    }
  }

  async function rescore() {
    setBusy(true);
    try {
      await store.saveSettings(settings);
      const note = await scoreAll("");
      setStatus(note.trim() || "Drills are already scored for this rating.");
    } finally {
      setBusy(false);
      await reload();
    }
  }

  async function importAndAnalyse(selectedSource?: "lichess" | "chesscom") {
    setBusy(true);
    try {
      await store.saveSettings(settings);
      const { added, errors } = await importGames(store, fetch, setStatus, selectedSource);
      const prefix = `Imported ${added} new games.${errors.length ? ` ${errors.join(" ")}` : ""}`;
      setStatus(`${prefix} Analysing…`);
      const found = await analyseAll(prefix);
      setStatus(`${prefix} Found ${found} new mistakes.${await scoreAll(`${prefix} Found ${found} new mistakes.`)}`);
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
      setStatus(`${prefix} Found ${found} new mistakes.${await scoreAll(`${prefix} Found ${found} new mistakes.`)}`);
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      await reload();
    }
  }

  return (
    <main className="workspace coach-workspace">
      <div>
        <p className="eyebrow">Personal practice</p>
        <h1 className="coach-heading">Coach</h1>
        <div className="coach-tabs" aria-label="Coach sections">
          {(["drill", "ideas", "patterns", "data"] as Tab[]).map((t) => (
            <Button key={t} variant={tab === t ? "secondary" : "ghost"} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {t === "drill" ? "Today" : t === "ideas" ? "Ideas" : t === "patterns" ? "Patterns" : "Games & data"}
            </Button>
          ))}
        </div>
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          {games.length} games, {mistakes.length} mistakes. Everything is stored in this browser only.
        </p>
        <div className="mt-6">
          {tab === "drill" && (!loaded ? <p>Loading Coach…</p> : <>
            {status && <p role="status">{status}</p>}
            {games.length === 0 && mistakes.length === 0 ? <section className="coach-first-import"><h2>Import your games</h2>
              <label>Source <select value={source} onChange={(event) => setSource(event.target.value as "lichess" | "chesscom")}><option value="lichess">Lichess</option><option value="chesscom">chess.com</option></select></label>
              <label>Username <Input value={source === "lichess" ? settings.lichessUsername : settings.chesscomUsername} onChange={(event) => setSettings({ ...settings, [source === "lichess" ? "lichessUsername" : "chesscomUsername"]: event.target.value })} /></label>
              <Button disabled={busy || !(source === "lichess" ? settings.lichessUsername : settings.chesscomUsername).trim()} onClick={() => void importAndAnalyse(source)}>{busy ? "Working…" : "Import and analyse"}</Button>
              {source === "chesscom" && !busy && status.includes("chess.com:") && <label>Import a chess.com archive <input type="file" accept="application/json" disabled={busy} onChange={(event) => event.target.files?.[0] && void importArchive(event.target.files[0])} /></label>}
            </section> : <Drill mistakes={mistakes} games={games} drills={drills} store={store} playerRating={playerRating} onChange={reload} busy={busy} missed={missed} setMissed={setMissed} />}
          </>)}
          {tab === "ideas" && <Ideas mistakes={mistakes} games={games} playerRating={playerRating} />}
          {tab === "patterns" && <Patterns mistakes={mistakes} />}
          {tab === "data" && (
            <DataPanel store={store} settings={settings} setSettings={setSettings} status={status} busy={busy} playerRating={playerRating} onRescore={rescore} onImport={() => void importAndAnalyse()} onArchive={importArchive} onChange={reload} setStatus={setStatus} />
          )}
        </div>
      </div>
    </main>
  );
}

function Drill({ mistakes, games, drills, store, playerRating, onChange, busy, missed, setMissed }: { mistakes: Mistake[]; games: CoachGame[]; drills: Map<string, DrillState>; store: CoachStore; playerRating: number | null; onChange: () => Promise<void>; busy: boolean; missed: Set<string>; setMissed: React.Dispatch<React.SetStateAction<Set<string>>> }) {
  const [session, setSession] = useState<Session<Mistake> | null>(null);
  const queue = useMemo(() => buildQueue(mistakes, drills, new Date(), undefined, playerRating), [mistakes, drills, playerRating]);
  if (!session) {
    return <section className="coach-review-panel"><p>{queue.length ? `${queue.length} drills due` : mistakes.length ? "Nothing due today. Come back tomorrow." : games.length ? "No eligible positions found in your imported games." : "No mistakes yet."}</p>{queue.length > 0 && <Button disabled={busy} onClick={() => setSession(startSession(queue))}>Start drills</Button>}</section>;
  }
  const current = session.positions[session.cursor];
  if (!current) {
    const dueIds = new Set(queue.map((mistake) => mistake.id));
    const skippedDue = session.skipped.filter((mistake) => dueIds.has(mistake.id));
    return <section className="coach-review-panel" aria-live="polite">
      <h2>Session complete</h2>
      <p>{session.solved} solved · {session.skipped.length} skipped</p>
      {skippedDue.length > 0 && <Button onClick={() => setSession(startSession(skippedDue))}>Return to skipped positions</Button>}
    </section>;
  }
  const game = games.find((g) => g.key === current.gameKey);
  return (
    <DrillCard
      key={current.id}
      mistake={current}
      game={game}
      position={session.cursor + 1}
      total={session.positions.length}
      playerRating={playerRating}
      previouslyMissed={missed.has(current.id)}
      onMiss={() => setMissed((previous) => new Set(previous).add(current.id))}
      onFinish={async (firstTry) => {
        const base = drills.get(current.id) ?? newDrillState(current.id, new Date());
        await store.putDrill(recordAttempt(base, firstTry, new Date()));
        await onChange();
      }}
      onNext={() => setSession((previous) => previous && advanceSession(previous, "solved"))}
      onSkip={() => setSession((previous) => previous && advanceSession(previous, "skipped"))}
    />
  );
}

function DrillCard({ mistake, game, position, total, playerRating, previouslyMissed, onMiss, onFinish, onNext, onSkip }: { mistake: Mistake; game?: CoachGame; position: number; total: number; playerRating: number | null; previouslyMissed: boolean; onMiss: () => void; onFinish: (firstTry: boolean) => Promise<void>; onNext: () => void; onSkip: () => void }) {
  const [fen, setFen] = useState(mistake.fen);
  const [wrongs, setWrongs] = useState(0);
  const [solved, setSolved] = useState(false);
  const [message, setMessage] = useState("");
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [busy, setBusy] = useState(false);
  const [ungraded, setUngraded] = useState(false);
  const [showSaved, setShowSaved] = useState(false);
  const [needsRetry, setNeedsRetry] = useState(false);
  const [saving, setSaving] = useState(false);
  const recorded = useRef(false);
  const locked = useRef(false);
  const sequence = useRef(0);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => () => {
    sequence.current++;
    controller.current?.abort();
  }, []);

  function onDrop(from: Square, to: Square, promotion?: PieceSymbol): boolean {
    if (solved || locked.current) return false;
    const chess = new Chess(mistake.fen);
    let move;
    try {
      move = chess.move({ from, to, promotion });
    } catch {
      return false;
    }
    const uci = `${move.from}${move.to}${move.promotion ?? ""}`;
    const id = ++sequence.current;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    locked.current = true;
    setBusy(true);
    setUngraded(false);
    setShowSaved(false);
    setFen(chess.fen());
    setMessage(`Checking ${move.san}…`);
    void assessMove(mistake.fen, uci, undefined, abort.signal).then(async (result) => {
      if (id !== sequence.current || abort.signal.aborted) return;
      locked.current = false;
      setBusy(false);
      if (!result) {
        setFen(mistake.fen);
        setUngraded(true);
        setMessage(`Could not assess ${move.san}. This attempt was not graded.`);
      } else if (result.grade === "sound") {
        setSolved(true);
        setMessage(`Correct: ${move.san} is a sound move.`);
        setLesson(teachMove(mistake.fen, result.attempted, savedLine(mistake.fen, mistake.line)));
        if (!recorded.current) {
          recorded.current = true;
          setSaving(true);
          try {
            await onFinish(wrongs === 0 && !previouslyMissed);
          } catch {
            if (id === sequence.current) setMessage(`Correct: ${move.san} is sound, but the review could not be saved.`);
          } finally {
            if (id === sequence.current) setSaving(false);
          }
        }
      } else {
        setWrongs((count) => count + 1);
        onMiss();
        locked.current = true;
        setNeedsRetry(true);
        setMessage(explainAttempt(mistake.fen, result));
      }
    });
    return true;
  }

  const fallback = ungraded ? savedLine(mistake.fen, mistake.line) : null;
  const validFallback = fallback?.[0]?.san === mistake.bestSan ? fallback : null;

  return (
    <div className="coach-drill-layout">
      <Chessboard position={fen} playerColor={mistake.playerColor} disabled={solved || busy || needsRetry} onMove={(from, to, _piece, promotion) => onDrop(from, to, promotion as PieceSymbol | undefined)} onPromotionCheck={(from, to) => !solved && !locked.current && legalPromotion(mistake.fen, from, to)} />
      <div className="coach-review-panel">
        <p className="text-[var(--text-muted)]">Position {position} of {total} · {mistake.severity} · {mistake.phase} · {mistake.opening}</p>
        <p className="text-xl">Find a better move for {mistake.playerColor === "w" ? "White" : "Black"}.</p>
        <FindNote mistake={mistake} playerRating={playerRating} />
        <p className="min-h-12 text-[var(--text-muted)]" aria-live="polite">{message}</p>
        {ungraded && validFallback && !showSaved && <Button variant="ghost" onClick={() => setShowSaved(true)}>Show saved solution</Button>}
        {showSaved && validFallback && <p className="text-[var(--text-muted)]">Saved line, not graded: {validFallback.map((move) => move.san).join(" ")}</p>}
        {lesson && <div className="space-y-2 text-[var(--text-muted)]"><p>{lesson.point}</p><p>{lesson.cue}</p><p>{lesson.question} <span className="text-[var(--text-muted)]">Answer: {lesson.answer}</span></p></div>}
        {solved && game && (
          <a className="text-[var(--accent-ink)] underline" href={`${game.url}#${mistake.ply + 1}`} target="_blank" rel="noreferrer">Open the original game</a>
        )}
        {solved ? (
          <Button disabled={saving} onClick={onNext}>{saving ? "Saving review…" : "Next position"}</Button>
        ) : (<>
          {needsRetry && <Button onClick={() => { locked.current = false; setNeedsRetry(false); setFen(mistake.fen); setMessage(""); }}>Try again</Button>}
          <Button variant="ghost" onClick={onSkip}>Skip for now</Button>
        </>)}
      </div>
    </div>
  );
}

function FindNote({ mistake, playerRating }: { mistake: Mistake; playerRating: number | null }) {
  const f = mistake.findability;
  if (!f || playerRating === null || f.centre !== clampRating(playerRating) || f.findRating === null) return null;
  const floor = ratingWindow(playerRating)[0];
  const text = f.findRating <= floor ? `Players rated ${floor} or lower find this at least half the time.` : `Players rated ${f.findRating} find this half the time.`;
  const stretch = groupOf(mistake, playerRating) === "stretch";
  return <p className="text-sm text-[var(--text-muted)]">{text}{stretch ? " A stretch for you." : ""}</p>;
}

function Ideas({ mistakes, games, playerRating }: { mistakes: Mistake[]; games: CoachGame[]; playerRating: number | null }) {
  const [shown, setShown] = useState(10);
  const ideas = outOfReach(mistakes, playerRating);
  if (!ideas.length) return <p className="text-[var(--text-muted)]">Nothing here. Positions that few players at your rating would find appear here as ideas to study, not drills.</p>;
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-[var(--text-muted)]">Maia-3 says few players at your rating find these in a game. They are not drilled; study the idea and the line.</p>
      {ideas.slice(0, shown).map((m) => {
        const game = games.find((g) => g.key === m.gameKey);
        const f = m.findability;
        return (
          <div key={m.id} className="grid gap-4 md:grid-cols-[16rem_1fr]">
            <StaticBoard position={m.fen} arePiecesDraggable={false} boardWidth={256} boardOrientation={m.playerColor === "b" ? "black" : "white"} {...board} />
            <div className="flex flex-col gap-1">
              <p className="text-[var(--text-muted)]">{m.severity} · {m.phase} · {m.opening}</p>
              <p>You played {m.playedSan}; better was <span className="font-semibold">{m.bestSan}</span>.</p>
              <p className="text-[var(--text-muted)]">Line: {m.line.join(" ")}</p>
              <p className="text-sm text-[var(--text-muted)]">{f?.findRating ? `Players rated about ${f.findRating} find this half the time.` : f ? `Not even players rated ${f.centre + 500} find this half the time.` : ""}</p>
              {game && <a className="text-[var(--accent-ink)] underline" href={`${game.url}#${m.ply + 1}`} target="_blank" rel="noreferrer">Open the original game</a>}
            </div>
          </div>
        );
      })}
      {ideas.length > shown && <Button variant="secondary" onClick={() => setShown(shown + 10)}>Show more</Button>}
    </div>
  );
}

function Patterns({ mistakes }: { mistakes: Mistake[] }) {
  if (!mistakes.length) return <p className="text-[var(--text-muted)]">No mistakes analysed yet.</p>;
  const byPhase = clusterBy(mistakes, (m) => m.phase).sort((a, b) => PHASES.indexOf(a.label as never) - PHASES.indexOf(b.label as never));
  const byOpening = clusterBy(mistakes, (m) => m.opening).slice(0, 10);
  const max = Math.max(...byOpening.map((c) => c.mistakes), ...byPhase.map((c) => c.mistakes));
  const Bars = ({ rows }: { rows: ReturnType<typeof clusterBy> }) => (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={r.label} className="coach-pattern-row">
          <span className="truncate capitalize">{r.label}</span>
          <span className="h-3 rounded bg-[var(--sub)]"><span className="block h-3 rounded bg-[var(--action)]" style={{ width: `${(r.mistakes / max) * 100}%` }} /></span>
          <span className="text-[var(--text-muted)]">{r.mistakes} ({r.blunders} blunders)</span>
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

function DataPanel({ store, settings, setSettings, playerRating, status, busy, onRescore, onImport, onArchive, onChange, setStatus }: { store: CoachStore; settings: CoachSettings; setSettings: (s: CoachSettings) => void; playerRating: number | null; status: string; busy: boolean; onRescore: () => void; onImport: () => void; onArchive: (f: File) => void; onChange: () => Promise<void>; setStatus: (s: string) => void }) {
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
      <label className="flex flex-col gap-1">Your rating, on Lichess's scale
        <Input type="number" min={600} max={2600} placeholder={playerRating === null ? "Import games first" : `${playerRating} (from your latest game)`} value={settings.playerRating ?? ""} onChange={(e) => setSettings({ ...settings, playerRating: e.target.value === "" ? null : Math.max(0, Number(e.target.value) || 0) })} onBlur={() => !busy && onRescore()} />
        <span className="text-xs text-[var(--text-muted)]">Drills are picked by how often players at this rating find the move. chess.com ratings run about 200 to 400 below Lichess, so add that if you play there. Leave blank to use your latest Lichess game (chess.com ratings get +{WINDOW_BELOW}).</span>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={settings.useMaia} onChange={(e) => setSettings({ ...settings, useMaia: e.target.checked })} />
        Pick drills with Maia-3 (downloads about 46 MB once)
      </label>
      <Button disabled={busy} onClick={onImport}>{busy ? "Working…" : "Import and analyse"}</Button>
      <p className="min-h-6 text-[var(--text-muted)]">{status}</p>
      <label className="text-sm text-[var(--text-muted)]">If chess.com refuses the request, save a month from <span className="font-mono">api.chess.com/pub/player/NAME/games/YYYY/MM</span> and import it here:
        <input type="file" accept="application/json" disabled={busy} className="mt-1 block text-sm" onChange={(e) => e.target.files?.[0] && onArchive(e.target.files[0])} />
      </label>
      <div className="flex gap-2">
        <Button variant="secondary" onClick={exportFile}>Export all data</Button>
        <label className="inline-flex cursor-pointer items-center min-h-11 rounded-md border border-[var(--edge)] bg-[var(--surface)] px-4 text-sm">
          Import file
          <input type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} />
        </label>
      </div>
      <p className="text-xs text-[var(--text-muted)]">Browser storage can be cleared, so export now and then. Analysis uses Stockfish (stockfish.js, GPL-3.0); review timing uses ts-fsrs. Drill picking uses <a className="underline" href="https://github.com/CSSLab/maia3">Maia-3</a> (CSSLab, AGPL-3.0), model file from the <a className="underline" href="https://github.com/CSSLab/maia-platform-frontend">maiachess.com frontend</a> (GPL-3.0), run with onnxruntime-web.</p>
    </div>
  );
}
