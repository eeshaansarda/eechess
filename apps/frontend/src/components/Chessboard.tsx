import { Chess, type Square } from "chess.js";
import { Chessboard as Board } from "react-chessboard";
import { memo, useState } from "react";

type Props = {
    position: string;
    onMove: (from: Square, to: Square, piece: string, promotion?: string) => boolean;
    playerColor: "w" | "b" | null;
    disabled?: boolean;
    onPromotionCheck?: (from: Square, to: Square) => boolean;
};

const Chessboard = memo(({ position, onMove, playerColor, disabled = false, onPromotionCheck }: Props) => {
    const [selected, setSelected] = useState<Square | null>(null);
    const [cursor, setCursor] = useState<Square>("e2");
    const [keyboard, setKeyboard] = useState(false);
    const chess = new Chess(position);

    function choose(square: Square) {
        if (disabled) return;
        const piece = chess.get(square);
        if (selected && selected !== square) {
            const moving = chess.get(selected);
            if (moving && onMove(selected, square, `${moving.color}${moving.type.toUpperCase()}`, moving.type === "p" && (square[1] === "8" || square[1] === "1") ? "q" : undefined)) {
                setSelected(null);
                return;
            }
        }
        setSelected(piece && piece.color === playerColor ? square : null);
    }

    function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
        const direction = playerColor === "b" ? -1 : 1;
        const shifts: Record<string, [number, number]> = {
            ArrowLeft: [-direction, 0], ArrowRight: [direction, 0],
            ArrowUp: [0, direction], ArrowDown: [0, -direction],
        };
        if (event.key in shifts) {
            event.preventDefault();
            const [dx, dy] = shifts[event.key];
            const file = Math.max(0, Math.min(7, cursor.charCodeAt(0) - 97 + dx));
            const rank = Math.max(1, Math.min(8, Number(cursor[1]) + dy));
            setCursor(`${String.fromCharCode(97 + file)}${rank}` as Square);
        } else if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            choose(cursor);
        }
    }

    return <div tabIndex={0} role="application" aria-label={`Chessboard. ${cursor} selected for keyboard navigation. Use arrow keys to choose a square and Enter to select or move.`} onFocus={() => setKeyboard(true)} onBlur={() => setKeyboard(false)} onKeyDown={onKeyDown}>
        <Board
            position={position}
            onPieceDrop={(from, to, piece) => { setSelected(null); return onMove(from, to, piece); }}
            onPromotionCheck={onPromotionCheck}
            onPromotionPieceSelect={(piece, from, to) => !!piece && !!from && !!to && onMove(from, to, piece, piece[1].toLowerCase())}
            arePiecesDraggable={!disabled && !!playerColor}
            onSquareClick={(square) => { setCursor(square); choose(square); }}
            boardOrientation={playerColor === "b" ? "black" : "white"}
            customBoardStyle={{ borderRadius: "4px" }}
            customDarkSquareStyle={{ backgroundColor: "var(--tile-dark)" }}
            customLightSquareStyle={{ backgroundColor: "var(--tile-light)" }}
            customSquareStyles={{ ...(selected ? { [selected]: { boxShadow: "inset 0 0 0 4px var(--tile-focus)" } } : {}), ...(keyboard ? { [cursor]: { outline: "3px solid var(--tile-focus)", outlineOffset: "-3px" } } : {}) }}
        />
    </div>;
});

export default Chessboard;
