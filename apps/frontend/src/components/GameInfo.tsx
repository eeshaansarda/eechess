import { useGameStore } from "@/lib/store";
import { useState } from "react";

type Props = {
    onStart: () => void;
    onLeaveQueue: () => void;
    onSpectate: (gameId: string) => void;
    onResign: () => void;
    onClearSearchMarker: () => void;
    onLeaveSpectating: () => void;
    spectating: boolean;
    spectatorError: string;
    queueWarning: boolean;
    notice: string;
    leavingQueue: boolean;
};

export function GameInfo({ onStart, onLeaveQueue, onSpectate, onResign, spectating, spectatorError, leavingQueue, onClearSearchMarker, onLeaveSpectating, queueWarning, notice }: Props) {
    const { started, isSeeking, gameId, game, playerColor, gameOver, gameResult, resetGame } = useGameStore();
    const [spectatorId, setSpectatorId] = useState('');
    const [confirmResign, setConfirmResign] = useState(false);

    if (gameOver) {
        return <div className="game-panel-content"><p className="eyebrow">Game finished</p><h1>{gameResult}</h1><p>The final position remains on the board.</p><button className="action-primary" onClick={playerColor ? resetGame : onLeaveSpectating}>Back to lobby</button></div>;
    }
    if (!started) {
        return (
            <div className="game-panel-content">
                <p className="eyebrow">Play online</p>
                <h1>{isSeeking ? "Finding an opponent" : "Ready to play?"}</h1>
                <p>{isSeeking ? "Searching for another player. You can leave the queue at any time." : "Find an opponent, or watch an existing game."}</p>
                {isSeeking ? <button className="action-secondary" disabled={leavingQueue} onClick={onLeaveQueue}>{leavingQueue ? "Leaving queue…" : "Leave queue"}</button> : <button className="action-primary" onClick={onStart}>Find opponent</button>}
                {notice && <p role="status">{notice}</p>}
                {queueWarning && <div role="alert"><p>A search may be active in another tab. Close it before searching here.</p><button className="action-secondary" onClick={onClearSearchMarker}>Search in this tab</button></div>}
                {!isSeeking && <section className="game-card">
                    <h2>Spectate a game</h2>
                    <label htmlFor="spectator-id">Game ID</label>
                    <input id="spectator-id" value={spectatorId} onChange={(event) => setSpectatorId(event.target.value)} placeholder="Enter game ID" />
                    <button className="action-secondary" disabled={!spectatorId.trim() || spectating} onClick={() => onSpectate(spectatorId)}>{spectating ? "Connecting to game…" : "Watch game"}</button>
                    {spectatorError && <p role="alert">{spectatorError}</p>}
                </section>}
            </div>
        );
    }
    return (
        <div className="game-panel-content">
            <p className="eyebrow">{playerColor ? "Live game" : "Spectating"}</p>
            <h1>{game.turn() === 'w' ? 'White' : 'Black'} to move</h1>
            <p>{playerColor ? `You are playing ${playerColor === 'w' ? 'White' : 'Black'}.` : 'You are watching this game.'}</p>
            <div className="game-card"><h2>Game ID</h2><p className="game-id">{gameId}</p></div>
            {!playerColor && <button className="action-secondary" onClick={onLeaveSpectating}>Back to lobby</button>}
            {playerColor && (confirmResign ? <div className="game-card"><p>Resign this game?</p><button className="action-secondary" onClick={() => setConfirmResign(false)}>Keep playing</button><button className="action-secondary" onClick={() => { setConfirmResign(false); onResign(); }}>Confirm resignation</button></div> : <button className="action-secondary" onClick={() => setConfirmResign(true)}>Resign</button>)}
        </div>
    );
}
