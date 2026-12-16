/*
 * Not part of WintrChess. Chess.com describes Tricky (!?) as "An OK move that is
 * difficult to play against"; its exact rule is not public, so this approximates it:
 * the opponent has one good answer, which a shallow search tends to overlook,
 * or which is a quiet move with every alternative clearly worse.
 */
import { StateTreeNode } from "@/types/game/position/StateTreeNode";
import { ExtractedCurrentNode } from "../types/ExtractedNode";
import { adaptPieceColour, flipPieceColour } from "@/constants/PieceColour";
import { getExpectedPointsLoss } from "../expectedPoints";
import { parseUciMove } from "@/lib/utils/chess";

const SHALLOW_DEPTH = 6;
const MIN_REPLY_GAP = 0.12;
const ONLY_REPLY_GAP = 0.22;

export function considerTrickyClassification(node: StateTreeNode, current: ExtractedCurrentNode) {
    if (current.board.isCheck() || current.board.moves().length < 5) return false;
    if (current.subjectiveEvaluation.type == "mate") return false;
    if (Math.abs(current.subjectiveEvaluation.value) > 400) return false;

    const reply = current.topLine.moves.at(0);
    if (!reply || !current.secondTopLine) return false;

    // Taking back on the same square is an obvious answer
    if (parseUciMove(reply.uci).to == current.playedMove.to) return false;

    const gap = getExpectedPointsLoss(
        current.evaluation,
        current.secondTopLine.evaluation,
        flipPieceColour(adaptPieceColour(current.playedMove.color))
    );
    if (gap < MIN_REPLY_GAP) return false;

    const shallow = (node.search || []).filter(s => s.depth <= SHALLOW_DEPTH);
    const overlooked = shallow.length >= 3
        && shallow.filter(s => s.move != reply.uci).length / shallow.length >= 0.3;

    return overlooked || (gap >= ONLY_REPLY_GAP && !/[x+]/.test(reply.san));
}
