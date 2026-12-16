import {
    ExtractedCurrentNode,
    ExtractedPreviousNode
} from "../types/ExtractedNode";
import { flipPieceColour, adaptPieceColour } from "@/constants/PieceColour";
import { getCaptureSquare } from "@/lib/utils/chess";
import { getExpectedPointsLoss } from "../expectedPoints";
import { isMoveCriticalCandidate } from "../utils/criticalMove";
import { StateTreeNode } from "@/types/game/position/StateTreeNode";
import { pieceValues } from "@/constants/utils";
import { isPieceSafe } from "../utils/pieceSafety";

// How much worse the second best move must be. The engine's last score jumps
// about, so this is the median over the last depths it went through anyway.
// Answers to a check are easier to find, so they need more.
const MIN_LAST_GAP = 0.05;
const MIN_GAP = 0.065, MIN_GAP_IN_CHECK = 0.08, MIN_DEPTH = 8, DEPTHS = 5;

export function considerCriticalClassification(
    previous: ExtractedPreviousNode,
    current: ExtractedCurrentNode,
    search?: StateTreeNode["search"]
) {
    if (!isMoveCriticalCandidate(previous, current)) return false;

    // It is not critical to find moves where you have mate
    if (
        current.subjectiveEvaluation.type == "mate"
        && current.subjectiveEvaluation.value > 0
    ) return false;

    // With two or three ways out of check there is little to find
    if (previous.board.isCheck() && previous.board.moves().length <= 3) return false;

    // Taking back is not hard to find
    if (
        current.playedMove.captured
        && previous.state.move?.uci.slice(2, 4) == current.playedMove.to
    ) return false;

    // Nor is an even trade, or taking something dearer
    if (
        current.playedMove.captured
        && pieceValues[current.playedMove.captured] >= pieceValues[current.playedMove.piece]
    ) return false;

    // A critical move cannot be a capture of free material
    if (current.playedMove.captured) {
        const capturedPieceSafety = isPieceSafe(
            previous.board,
            {
                color: flipPieceColour(current.playedMove.color),
                square: getCaptureSquare(current.playedMove),
                type: current.playedMove.captured
            }
        );

        if (!capturedPieceSafety) return false;
    }

    if (!previous.secondTopLine?.evaluation) return false;

    const secondTopMovePointLoss = getExpectedPointsLoss(
        previous.evaluation,
        previous.secondTopLine.evaluation,
        adaptPieceColour(current.playedMove.color)
    );

    const gaps = (search ?? []).filter(s => s.depth >= MIN_DEPTH && s.first && s.second)
        .slice(-DEPTHS)
        .map(s => s.move == current.playedMove.lan
            ? getExpectedPointsLoss(s.first!, s.second!, adaptPieceColour(current.playedMove.color)) : 0);
    // Too few depths to judge by: rely on the last score, but ask for more
    if (gaps.length < DEPTHS) return secondTopMovePointLoss >= 0.08;
    // The gap must still be there when the engine has looked deepest
    if (gaps.at(-1)! < MIN_LAST_GAP) return false;
    gaps.sort((a, b) => a - b);
    return gaps[gaps.length >> 1] >= (previous.board.isCheck() ? MIN_GAP_IN_CHECK : MIN_GAP);
}