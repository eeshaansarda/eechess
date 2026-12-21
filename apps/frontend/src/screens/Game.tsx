import { useGameSocket } from "@/hooks/useGameSocket";
import { useGameStore } from "@/lib/store";
import { GameBoard } from "@/components/GameBoard";
import { GameInfo } from "@/components/GameInfo";

function Game() {
    const { socket, connectionStatus, reconnect, sendMove, startGame, spectateGame, resignGame, leaveQueue, leavingQueue, spectating, spectatorError, queueWarning, notice, clearSearchMarker, leaveSpectating } = useGameSocket();
    const { started, gameOver } = useGameStore();

    return (
        <main className={`workspace game-layout ${!started && !gameOver ? "game-setup" : ""}`}>
            <div className="board-frame">
                <div className="board-meta"><span>{gameOver ? "Final position" : started ? "Current position" : "Starting position"}</span></div>
                <GameBoard onMove={sendMove} />
            </div>
            <section className="game-panel" aria-live="polite">
                {!socket ? <div className="game-panel-content"><p className="eyebrow">Play online</p><h1>{connectionStatus === "connecting" ? "Connecting…" : "Connection lost"}</h1><p>{connectionStatus === "connecting" ? "Connecting to the chess server." : "Your game may still be available. Reconnect to continue."}</p>{connectionStatus === "disconnected" && <button className="action-primary" onClick={reconnect}>Reconnect</button>}</div> : <GameInfo onStart={startGame} onLeaveQueue={leaveQueue} onSpectate={spectateGame} onResign={resignGame} leavingQueue={leavingQueue} spectating={spectating} spectatorError={spectatorError} queueWarning={queueWarning} notice={notice} onClearSearchMarker={clearSearchMarker} onLeaveSpectating={leaveSpectating} />}
            </section>
        </main>
    );
}

export default Game;
