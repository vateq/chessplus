export enum Classification {
    BRILLIANT = "brilliant", CRITICAL = "great", TRICKY = "tricky", THEORY = "book", BEST = "best",
    EXCELLENT = "excellent", OKAY = "good", INACCURACY = "inaccuracy", MISTAKE = "mistake",
    MISS = "miss", BLUNDER = "blunder", FORCED = "forced"
}
export const classifValues: Record<Classification, number> = {
    blunder: 0, mistake: 1, miss: 1, inaccuracy: 2, good: 3, tricky: 3, excellent: 4,
    best: 5, great: 5, brilliant: 5, forced: 5, book: 5
};
