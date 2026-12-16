import { maxBy } from "lodash-es";
import Evaluation from "./Evaluation";
export interface EngineLine { evaluation: Evaluation; source: string; depth: number; index: number; moves: { san: string; uci: string }[] }
export function getLineGroupSibling(lines: EngineLine[], ref: EngineLine, index: number) {
    return lines.find(l => l.depth == ref.depth && l.source == ref.source && l.index == index);
}
export function getTopEngineLine(lines: EngineLine[]) {
    return maxBy(lines, l => l.depth - l.index);
}
