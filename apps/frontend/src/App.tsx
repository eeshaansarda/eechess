import { Link } from "react-router";
import { Chessboard } from "react-chessboard";

function App() {
  return (
    <main className="workspace home-layout">
      <div className="board-frame home-board" aria-label="Starting chess position">
        <div className="board-meta"><span>Chess</span><span>Starting position</span></div>
        <Chessboard
          arePiecesDraggable={false}
          customDarkSquareStyle={{ backgroundColor: "var(--tile-dark)" }}
          customLightSquareStyle={{ backgroundColor: "var(--tile-light)" }}
        />
      </div>
      <section className="home-copy">
        <p className="eyebrow">Live chess · Personal practice</p>
        <h1>Chess to play.<br />Positions to study.</h1>
        <p>Play online or practise with positions from your games.</p>
        <div className="action-stack">
          <Link className="action-primary" to="/game">Play online</Link>
          <Link className="action-secondary" to="/coach">Open Coach</Link>
        </div>
      </section>
    </main>
  );
}

export default App;
