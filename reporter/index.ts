import { Chess } from "chess.js";
import { classify } from "./lib/reporter/classify";
import { getExpectedPoints, getExpectedPointsLoss, setRating } from "./lib/reporter/expectedPoints";
import { getOpeningName } from "./lib/reporter/utils/opening";
import { Classification } from "./constants/Classification";
import { PieceColour } from "./constants/PieceColour";
import { StateTreeNode } from "./types/game/position/StateTreeNode";
import { Evaluation } from "./types/game/position/Evaluation";

export interface SearchLine { index: number; depth: number; type: "centipawn" | "mate"; value: number; pv: string[] }
/** Scores are from White's side. `history` is the engine's first choice at each depth. */
export interface Search { lines: SearchLine[]; history: { depth: number; move: string; first?: Evaluation; second?: Evaluation }[] }

/** Positions to search: the UCI moves of the game, plus positions that need no search. */
export function prepare(startFen: string, sans: string[]) {
    const board = new Chess(startFen);
    const positions: { fen: string; final: Evaluation | null }[] = [{ fen: board.fen(), final: null }];
    const uci: string[] = [];
    for (const san of sans) {
        const move = board.move(san);
        uci.push(move.lan);
        const final: Evaluation | null = board.isCheckmate() ? { type: "mate", value: 0 }
            : board.isStalemate() || board.isInsufficientMaterial() ? { type: "centipawn", value: 0 } : null;
        positions.push({ fen: board.fen(), final });
    }
    return { positions, uci };
}

function toSan(fen: string, pv: string[]) {
    const board = new Chess(fen);
    const out: { san: string; uci: string }[] = [];
    for (const uci of pv.slice(0, 6)) {
        try { out.push({ san: board.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san, uci }); }
        catch { break; }
    }
    return out;
}

// An estimate: Chess.com publishes no formula. Two points (41.9 -> 200, 77.4 -> 1400)
// come from a real review, the rest is a guess.
const RATING_POINTS = [[42, 200], [60, 700], [77.4, 1400], [85, 1900], [92, 2400], [100, 3000]];
export function gameRating(accuracy: number | null, rating?: number) {
    if (accuracy == null) return null;
    const i = Math.max(1, RATING_POINTS.findIndex(([a]) => a >= accuracy));
    const [[a0, r0], [a1, r1]] = [RATING_POINTS[i - 1], RATING_POINTS[i]];
    const base = r0 + (accuracy - a0) / (a1 - a0) * (r1 - r0);
    // Strong players meet harder positions, so above 1500 their own rating counts too
    const weight = rating ? Math.min(0.6, Math.max(0, (rating - 1500) / 2500)) : 0;
    // An accurate game against weak play doesn't make a beginner a master
    const top = rating ? rating + 800 : Infinity;
    return Math.max(200, Math.round(Math.min(top, base * (1 - weight) + (rating ?? 0) * weight) / 50) * 50);
}

const LARGE_LOSS = 0.1;
const PHASES = ["opening", "middlegame", "endgame"] as const;
type Phase = typeof PHASES[number];

// Our own rule, by knights, bishops, rooks and queens left; Chess.com does not publish its one
function phases(fens: string[], lastBook: number): Phase[] {
    let reached = 0;
    return fens.map((fen, ply) => {
        const pieces = (fen.split(" ")[0].match(/[nbrq]/gi) ?? []).length;
        const now = pieces <= 6 ? 2 : ply > lastBook && (pieces <= 10 || ply > 20) ? 1 : 0;
        reached = Math.max(reached, now);
        return PHASES[reached];
    });
}

export function report(startFen: string, sans: string[], searches: Search[], ratings: { white?: number; black?: number } = {}, bookPlies = 0) {
    const { positions, uci } = prepare(startFen, sans);
    let parent: StateTreeNode | undefined;
    const losses: number[] = [];
    const moves: Record<string, any>[] = [];
    let opening: string | undefined;
    // Every move up to the last known opening position is book, also when a
    // position on the way has no name of its own.
    const lastBook = Math.max(bookPlies, positions.findLastIndex((p, i) => i > 0 && !p.final && getOpeningName(p.fen)));

    const phase = phases(positions.map(p => p.fen), lastBook);

    for (let i = 0; i < positions.length; i++) {
        const { fen, final } = positions[i];
        const colour = positions[Math.max(0, i - 1)].fen.split(" ")[1] == "w" ? PieceColour.WHITE : PieceColour.BLACK;
        const node: StateTreeNode = {
            parent, search: searches[i].history,
            state: {
                fen, moveColour: i ? colour : undefined,
                move: i ? { san: sans[i - 1], uci: uci[i - 1] } : undefined,
                engineLines: final
                    ? [{ evaluation: final, source: "sf", depth: 0, index: 1, moves: [] }]
                    : searches[i].lines.map(l => ({
                        evaluation: { type: l.type, value: l.value },
                        source: "sf", depth: l.depth, index: l.index, moves: toSan(fen, l.pv)
                    }))
            }
        };
        if (parent) {
            setRating(colour == PieceColour.WHITE ? ratings.white : ratings.black);
            const before = parent.state.engineLines[0], after = node.state.engineLines[0];
            let kind = i <= lastBook && !final ? Classification.THEORY : classify(node);
            const loss = before.moves[0]?.uci == uci[i - 1] ? 0
                : getExpectedPointsLoss(before.evaluation, after.evaluation, colour);

            // Miss: the opponent has just erred and the chance was not taken,
            // while the mover is no worse off than before that error.
            const previousLoss = losses.at(-1) ?? 0;
            if ((kind == Classification.MISTAKE || kind == Classification.BLUNDER) && previousLoss >= LARGE_LOSS && i >= 2) {
                const mine = (e: Evaluation, turn: PieceColour) => {
                    const p = getExpectedPoints(e, { moveColour: turn });
                    return colour == PieceColour.WHITE ? p : 1 - p;
                };
                const beforeError = mine(parent.parent!.state.engineLines[0].evaluation, colour);
                if (mine(after.evaluation, colour) >= beforeError - 0.05) kind = Classification.MISS;
            }
            losses.push(loss);
            opening = getOpeningName(fen) || opening;
            const pAfter = getExpectedPoints(after.evaluation, { moveColour: colour });
            moves.push({
                san: sans[i - 1], uci: uci[i - 1], white: colour == PieceColour.WHITE, kind, loss,
                evaluation: after.evaluation, winWhite: pAfter,
                best: before.moves[0] ?? null, line: before.moves.map(m => m.san), lineUci: before.moves.map(m => m.uci), phase: phase[i],
                sharp: /[x+#]/.test(sans[i - 1]) || /[x+#]/.test(before.moves[0]?.san ?? "")
                    || (!!parent.state.engineLines[1] && getExpectedPointsLoss(before.evaluation, parent.state.engineLines[1].evaluation, colour) >= 0.1),
                // First moves that are as good as the best one, for "retry"
                fine: parent.state.engineLines.filter(l => l.moves[0] && getExpectedPointsLoss(before.evaluation, l.evaluation, colour) < 0.02).map(l => l.moves[0].uci),
                // WintrChess's curve, made steeper to fit the reference review
                accuracy: Math.min(100, Math.max(0, 103.17 * Math.exp(-6 * loss) - 3.17))
            });
        }
        parent = node;
    }
    const accuracy = (white: boolean, part?: Phase) => {
        const all = moves.filter(m => m.white == white && (!part || m.phase == part));
        // Book moves say nothing about the player, unless there is nothing else
        const played = all.filter(m => m.kind != Classification.THEORY);
        const own = played.length ? played : all;
        return own.length ? own.reduce((s, m) => s + m.accuracy, 0) / own.length : null;
    };
    // Sharp positions (a capture, a check, or only one good move) against quiet ones; our own split
    const area = (white: boolean, sharp: boolean) => {
        const own = moves.filter(m => m.white == white && m.kind != Classification.THEORY && m.sharp == sharp);
        return own.length ? own.reduce((s, m) => s + m.accuracy, 0) / own.length : null;
    };
    return { moves, opening: opening ?? null, accuracy: { white: accuracy(true), black: accuracy(false) },
        tactics: { white: area(true, true), black: area(false, true) },
        strategy: { white: area(true, false), black: area(false, false) },
        gameRating: { white: gameRating(accuracy(true), ratings.white), black: gameRating(accuracy(false), ratings.black) },
        phases: PHASES.map(name => ({ name, white: accuracy(true, name), black: accuracy(false, name) })) };
}
