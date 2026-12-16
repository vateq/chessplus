import Evaluation from "@/types/game/position/Evaluation";
import { PieceColour, flipPieceColour } from "@/constants/PieceColour";

// Chess.com ties winning chances to the player's rating but publishes no numbers.
// 0.010 near 2850 reproduces the labels of a real review (test/reference.json);
// the flatter slope for lower ratings is an assumption.
let gradient = 0.006;
export function setRating(rating?: number | null) {
    const r = Math.min(2850, Math.max(800, rating || 1500));
    gradient = 0.0035 + (r - 800) * (0.0065 / 2050);
}

interface ExpectedPointsOptions {
    moveColour: PieceColour;
    centipawnGradient?: number;
}

export function getExpectedPoints(
    evaluation: Evaluation,
    options?: ExpectedPointsOptions
) {
    const opts = {
        centipawnGradient: gradient,
        ...options
    };

    if (evaluation.type == "mate") {
        if (evaluation.value == 0) {
            return Number(opts.moveColour == PieceColour.WHITE);
        }

        return Number(evaluation.value > 0);
    } else {
        return 1 / (1 + Math.exp(
            -opts.centipawnGradient * evaluation.value
        ));
    }
}

export function getExpectedPointsLoss(
    previousEvaluation: Evaluation,
    currentEvaluation: Evaluation,
    moveColour: PieceColour
) {
    return Math.max(0,
        (
            getExpectedPoints(previousEvaluation, {
                moveColour: flipPieceColour(moveColour)
            })
            - getExpectedPoints(currentEvaluation, { moveColour })
        )
        * (moveColour == PieceColour.WHITE ? 1 : -1)
    );
}