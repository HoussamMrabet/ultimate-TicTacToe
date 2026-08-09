/**
 * Difficulty tiers.
 *
 * In the full platform this type lives in the shared `@utt/contracts` package,
 * because the server and both clients all need to agree on it. This standalone
 * build has no server, so it is declared here instead — the only structural
 * difference between this copy of the AI and the one the platform ships.
 */
export type AiDifficulty = 'BEGINNER' | 'CASUAL' | 'SKILLED' | 'EXPERT' | 'MASTER';
