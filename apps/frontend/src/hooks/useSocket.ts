import { useCallback, useEffect, useState } from "react";
import { useGameStore } from "@/lib/store";

const WS_URL = import.meta.env.VITE_WS_URL || "ws://localhost:8080";

function getPlayerId() {
    let playerId = localStorage.getItem('playerId');
    if (!playerId) {
        playerId = Math.random().toString(36).substring(2, 9);
        localStorage.setItem('playerId', playerId);
    }
    return playerId;
}

export function useSocket() {
    const [socket, setSocket] = useState<WebSocket | null>(null);
    const [status, setStatus] = useState<"connecting" | "connected" | "disconnected">("connecting");
    const [generation, setGeneration] = useState(0);
    const reconnect = useCallback(() => {
        setStatus("connecting");
        setGeneration((value) => value + 1);
    }, []);

    useEffect(() => {
        let active = true;
        const ws = new WebSocket(`${WS_URL}?playerId=${getPlayerId()}`);
        ws.onopen = () => {
            if (!active) return;
            setSocket(ws);
            setStatus("connected");
        };
        ws.onclose = () => {
            if (!active) return;
            setSocket(null);
            setStatus("disconnected");
            if (useGameStore.getState().isSeeking) {
                localStorage.removeItem('isSeeking');
                useGameStore.getState().setIsSeeking(false);
            }
        };
        return () => {
            active = false;
            ws.close();
            if (useGameStore.getState().isSeeking) {
                localStorage.removeItem('isSeeking');
                useGameStore.getState().setIsSeeking(false);
            }
        };
    }, [generation]);

    return { socket, status, reconnect };
}
