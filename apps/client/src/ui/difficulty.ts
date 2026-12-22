import type { Difficulty } from '@nightlane/shared';

/** Names of the difficulties in the lobby (KONZEPT.md, section 7.8). */
export const DIFFICULTY_NAMES: Readonly<Record<Difficulty, string>> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
