import { Chess } from "chess.js";
import { ExtractedPreviousNode, ExtractedCurrentNode } from "../types/ExtractedNode";
import { isMoveCriticalCandidate } from "../utils/criticalMove";
import { getCompensation, getOffers } from "../utils/sacrifice";
import { pieceValues } from "@/constants/utils";

// Net material given up: a rook for a minor piece is 2, a piece for two pawns is 1
const MIN_FOR_PIECE = 2, MIN_FOR_PAWNS = 1;

// Centipawns of the second best move from which the game is won anyway
const ALREADY_WON = 600;

type Side = "w" | "b";
const isRealLoss = (offer: ReturnType<typeof getOffers>[number]) => getCompensation(offer.capture) != Infinity;

/** The least material this side must lose, whatever it plays. Taking something back counts. */
function unavoidableLoss(fen: string, colour: Side, played: string) {
    let least = Infinity;
    for (const move of new Chess(fen).moves({ verbose: true })) {
        if (move.san == played) continue;
        const gained = move.captured ? pieceValues[move.captured] : 0;
        const worst = Math.max(0, ...getOffers(move.after, colour).filter(isRealLoss).map(offer => offer.net));
        least = Math.min(least, worst - gained);
        if (least <= 0) return 0;
    }
    return least;
}

/**
 * @description A brilliant move is a good move that gives up material on
 * purpose: the opponent can take it, it could have been kept, it isn't
 * won straight back, and the game wasn't already won without it.
 */
export function considerBrilliantClassification(
    previous: ExtractedPreviousNode,
    current: ExtractedCurrentNode
) {
    if (!isMoveCriticalCandidate(previous, current)) return false;
    if (current.playedMove.promotion) return false;

    const other = previous.secondSubjectiveEvaluation;
    if (other && (other.type == "mate" ? other.value > 0 : other.value >= ALREADY_WON)) return false;

    const { color, captured, san } = current.playedMove;
    const gained = captured ? pieceValues[captured] : 0;
    const needed = gained <= 1 ? MIN_FOR_PAWNS : MIN_FOR_PIECE;

    const sacrificed = Math.max(0, ...getOffers(current.state.fen, color)
        .filter(offer => {
            const compensation = getCompensation(offer.capture);
            return compensation == Infinity || compensation < offer.net - gained;
        })
        .map(offer => offer.net - gained));
    if (sacrificed < needed) return false;

    // A fork or a trapped piece: the material was going anyway
    return sacrificed - unavoidableLoss(previous.state.fen, color, san) >= needed;
}
