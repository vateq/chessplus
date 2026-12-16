import { Chess, Move, Square, KING, PAWN } from "chess.js";
import { pieceValues } from "@/constants/utils";
import { adaptPieceColour } from "@/constants/PieceColour";
import { setFenTurn } from "@/lib/utils/chess";

/** Material the side to move wins by starting exchanges on a square with this capture. */
function exchange(board: Chess, capture: Move): number {
    const next = new Chess(board.fen());
    next.move(capture);
    const replies = next.moves({ verbose: true })
        .filter(m => m.captured && m.to == capture.to)
        .sort((a, b) => pieceValues[a.piece] - pieceValues[b.piece]);
    const won = pieceValues[capture.captured!];
    return replies.length ? won - Math.max(0, exchange(next, replies[0])) : won;
}

export interface Offer { square: Square; net: number; capture: Move }

/** Pieces (not pawns) that the opponent could win, with what each would cost. */
export function getOffers(fen: string, owner: "w" | "b"): Offer[] {
    let board: Chess;
    try { board = new Chess(setFenTurn(fen, adaptPieceColour(owner == "w" ? "b" : "w"))); } catch { return []; }
    const offers = new Map<Square, Offer>();
    for (const capture of board.moves({ verbose: true })) {
        if (!capture.captured || capture.captured == PAWN || capture.captured == KING) continue;
        const net = exchange(board, capture);
        if (net > 0 && net > (offers.get(capture.to)?.net ?? 0)) offers.set(capture.to, { square: capture.to, net, capture });
    }
    return [...offers.values()];
}

/** After the opponent takes: what the owner wins straight back, or Infinity when taking
 *  allows mate or leaves the owner stalemated. */
export function getCompensation(capture: Move) {
    const taken = new Chess(capture.after);
    if (taken.isStalemate()) return Infinity;
    let best = 0;
    for (const move of taken.moves({ verbose: true })) {
        if (move.san.endsWith("#")) return Infinity;
        // Recaptures on the same square are already counted in the offer
        if (move.captured && move.to != capture.to) best = Math.max(best, exchange(taken, move));
    }
    return best;
}
