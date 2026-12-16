import { Classification } from "@/constants/Classification";
import PieceColour from "@/constants/PieceColour";
import Evaluation from "./Evaluation";
import { EngineLine } from "./EngineLine";
export interface BoardState { fen: string; move?: { san: string; uci: string }; moveColour?: PieceColour; engineLines: EngineLine[]; classification?: Classification }
export interface StateTreeNode { state: BoardState; parent?: StateTreeNode; search?: { depth: number; move: string; first?: Evaluation; second?: Evaluation }[] }
