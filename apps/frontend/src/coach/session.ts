export type Session<T> = {
  positions: T[];
  cursor: number;
  solved: number;
  skipped: T[];
};

export function startSession<T>(positions: T[]): Session<T> {
  return { positions: [...positions], cursor: 0, solved: 0, skipped: [] };
}

export function advanceSession<T>(session: Session<T>, outcome: "solved" | "skipped"): Session<T> {
  const current = session.positions[session.cursor];
  if (current === undefined) return session;
  return {
    ...session,
    cursor: session.cursor + 1,
    solved: session.solved + (outcome === "solved" ? 1 : 0),
    skipped: outcome === "skipped" ? [...session.skipped, current] : session.skipped,
  };
}
