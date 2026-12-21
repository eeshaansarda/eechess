import { Link, NavLink, Outlet, useBlocker } from "react-router";
import { useEffect } from "react";
import { useGameStore } from "@/lib/store";

export function Shell() {
  const { started, playerColor, isSeeking } = useGameStore();

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if ((started && playerColor) || isSeeking) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [started, playerColor, isSeeking]);

  useBlocker(({ currentLocation, nextLocation }) => {
    if (currentLocation.pathname !== "/game" || nextLocation.pathname === "/game") return false;
    if ((started && playerColor) || isSeeking) {
      return !window.confirm(isSeeking ? "Leave the queue?" : "Leave this game? You forfeit if you do not reconnect within 60 seconds.");
    }
    if (started && !playerColor) useGameStore.getState().resetGame();
    return false;
  });

  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/">eechess</Link>
        <nav aria-label="Main navigation">
          <NavLink to="/" end>Home</NavLink>
          <NavLink to="/game">Play</NavLink>
          <NavLink to="/coach">Coach</NavLink>
        </nav>
      </header>
      <Outlet />
    </div>
  );
}
