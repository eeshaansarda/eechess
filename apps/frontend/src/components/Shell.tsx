import { Link, NavLink, useLocation } from "react-router";
import type { ReactNode } from "react";
import { useGameStore } from "@/lib/store";

export function Shell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { started, playerColor, isSeeking } = useGameStore();

  function confirmLeave(event: React.MouseEvent<HTMLAnchorElement>) {
    if (location.pathname !== "/game" || event.currentTarget.pathname === "/game") return;
    if ((started && playerColor) || isSeeking) {
      if (!window.confirm(isSeeking ? "Leave the queue?" : "Leave this game? You may need to reconnect.")) {
        event.preventDefault();
      }
    }
  }

  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/" onClick={confirmLeave}>eechess</Link>
        <nav aria-label="Main navigation">
          <NavLink to="/" end onClick={confirmLeave}>Home</NavLink>
          <NavLink to="/game" onClick={confirmLeave}>Play</NavLink>
          <NavLink to="/coach" onClick={confirmLeave}>Coach</NavLink>
        </nav>
      </header>
      {children}
    </div>
  );
}
