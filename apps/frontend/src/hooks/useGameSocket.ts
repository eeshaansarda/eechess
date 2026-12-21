import { useEffect, useRef, useState } from "react";
import { useSocket } from "./useSocket";
import { useNavigate } from "react-router";
import { useGameStore } from "@/lib/store";
import { Chess } from "chess.js";
import { MSG, type ServerMessage, type JoinGameClientMessage, type MakeMoveClientMessage, type ResignClientMessage, type ReconnectClientMessage, type MovePayload } from "@eechess/shared";

export function useGameSocket() {
    const { socket, status: connectionStatus, reconnect } = useSocket();
    const navigate = useNavigate();
    const [queueWarning, setQueueWarning] = useState(false);
    const [notice, setNotice] = useState("");
    const [spectatorError, setSpectatorError] = useState("");
    const [spectating, setSpectating] = useState(false);
    const [leavingQueue, setLeavingQueue] = useState(false);
    const {
        game,
        setGame,
        setStarted,
        setPlayerColor,
        setIsSeeking,
        setGameOver,
        setGameResult,
        setGameId,
        playerColor,
    } = useGameStore();

    const handler = useRef<(message: ServerMessage) => void>(() => {});
    const awaitingReconnect = useRef(false);

    useEffect(() => {
        if (!socket) return;

        const gameId = localStorage.getItem('gameId');
        if (gameId) {
            awaitingReconnect.current = true;
            const message: ReconnectClientMessage = { type: MSG.RECONNECT };
            socket.send(JSON.stringify(message));
        }

        // Check for game ID in URL for spectating
        const urlParams = new URLSearchParams(window.location.search);
        const gameIdFromUrl = urlParams.get('gameId');
        if (gameIdFromUrl) {
            const message: JoinGameClientMessage = { type: MSG.JOIN_GAME, payload: { gameId: gameIdFromUrl } };
            socket.send(JSON.stringify(message));
        }

        socket.onmessage = (event) => {
            try {
                const message: ServerMessage = JSON.parse(event.data);
                handler.current(message);
            } catch (error) {
                console.error("Error parsing message from server:", event.data, error);
            }
        };

        const handleStorageChange = (event: StorageEvent) => {
            if (event.key === 'isSeeking' && event.newValue === 'false') {
                setIsSeeking(false);
            }
        };

        window.addEventListener('storage', handleStorageChange);

        return () => {
            window.removeEventListener('storage', handleStorageChange);
        }
    }, [socket, setIsSeeking]);

    handler.current = (message: ServerMessage) => {
        switch (message.type) {
            case MSG.RECONNECT_FAILED:
                awaitingReconnect.current = false;
                localStorage.removeItem("gameId");
                useGameStore.getState().resetGame();
                setNotice("The game is no longer available. A disconnected player forfeits after 60 seconds.");
                break;
            case MSG.INIT_GAME: {
                awaitingReconnect.current = false;
                setLeavingQueue(false);
                const newGame = message.payload.fen ? new Chess(message.payload.fen) : new Chess();
                setGame(newGame);
                setPlayerColor(message.payload.color === "white" ? "w" : "b");
                setStarted(true);
                setIsSeeking(false);
                setGameId(message.payload.gameId);
                localStorage.setItem('gameId', message.payload.gameId);
                localStorage.setItem('isSeeking', 'false');
                break;
            }
            case MSG.GAME_STATE:
                setSpectating(false);
                setSpectatorError("");
                setGame(new Chess(message.payload.fen));
                setPlayerColor(null);
                setStarted(true);
                setIsSeeking(false);
                setGameId(message.payload.gameId);
                break;
            case MSG.MOVE: {
                const move = message.payload;
                const gameCopy = new Chess(game.fen());
                if (gameCopy.move(move)) {
                    setGame(gameCopy);
                } else {
                    console.warn("Invalid move received from server", move);
                }
                break;
            }
            case MSG.GAME_OVER:
                handleGameOver(message.payload.winner);
                break;
            case MSG.QUEUE_LEFT:
                setLeavingQueue(false);
                setIsSeeking(false);
                localStorage.removeItem('isSeeking');
                break;
            case MSG.ERROR:
                if (!useGameStore.getState().playerColor) {
                    useGameStore.getState().resetGame();
                    navigate('/game', { replace: true });
                }
                setSpectating(false);
                setSpectatorError(message.payload.message);
                break;
            default:
                console.warn("No such message", message);
        }
    };

    const handleGameOver = (winner: "white" | "black" | null) => {
        setGameOver(true);
        const isDraw = !winner;
        localStorage.removeItem('gameId');
        localStorage.removeItem('isSeeking');

        if (isDraw) {
            setGameResult("Draw!");
        } else {
            if (playerColor) {
                // Player is participating in the game
                const playerWon = (winner === "white" && playerColor === "w") ||
                    (winner === "black" && playerColor === "b");
                setGameResult(`You ${playerWon ? 'won' : 'lost'}!`);
            } else {
                // Spectator is watching the game
                setGameResult(`${winner === "white" ? "White" : "Black"} won!`);
            }
        }

        setStarted(false);
    };

    const sendMove = (from: string, to: string, piece: string, chosenPromotion?: string) => {
        if (!socket || !playerColor || awaitingReconnect.current || !useGameStore.getState().started) return false;
        if (playerColor !== piece[0] || playerColor !== game.turn()) return false;

        const promotion = chosenPromotion ?? (piece[1].toLowerCase() === "p" && (to[1] === "8" || to[1] === "1") ? "q" : undefined);
        const gameCopy = new Chess(game.fen());

        try {
            const moveResult = gameCopy.move({ from, to, promotion });
            if (moveResult === null) {
                return false;
            }
            const move: MovePayload = { from, to, promotion };
            const message: MakeMoveClientMessage = { type: MSG.MAKE_MOVE, payload: { move } };
            socket.send(JSON.stringify(message));
            setGame(gameCopy);
            return true;
        } catch (e) {
            console.warn("Invalid move attempted:", { from, to }, e);
            return false;
        }
    };

    const startGame = () => {
        if (!socket) return;

        const isSeeking = localStorage.getItem('isSeeking');
        if (isSeeking === 'true') {
            setQueueWarning(true);
            return;
        }
        setQueueWarning(false);
        setNotice("");

        setLeavingQueue(false);
        setIsSeeking(true);
        localStorage.setItem('isSeeking', 'true');
        const message: JoinGameClientMessage = { type: MSG.JOIN_GAME };
        socket.send(JSON.stringify(message));
    };

    const spectateGame = (gameId: string) => {
        if (!socket || !gameId.trim()) return;
        setSpectatorError("");
        navigate(`/game?gameId=${encodeURIComponent(gameId.trim())}`, { replace: true });
        setSpectating(true);
        const message: JoinGameClientMessage = { type: MSG.JOIN_GAME, payload: { gameId: gameId.trim() } };
        socket.send(JSON.stringify(message));
    };

    const resignGame = () => {
        if (!socket) return;
        const message: ResignClientMessage = { type: MSG.RESIGN };
        socket.send(JSON.stringify(message));
    };

    return {
        socket,
        connectionStatus,
        reconnect,
        spectating,
        spectatorError,
        queueWarning,
        notice,
        leavingQueue,
        leaveQueue: () => {
            if (!socket || leavingQueue) return;
            setLeavingQueue(true);
            socket.send(JSON.stringify({ type: MSG.LEAVE_QUEUE }));
        },
        sendMove,
        startGame,
        spectateGame,
        clearSearchMarker: () => { localStorage.removeItem('isSeeking'); setQueueWarning(false); startGame(); },
        leaveSpectating: () => {
            useGameStore.getState().resetGame();
            navigate('/game', { replace: true });
            reconnect();
        },
        resignGame,
    };
} 