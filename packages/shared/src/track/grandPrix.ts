import { difficultyScore, trackDifficulty, type Difficulty } from './difficulty.ts';
import type { TrackDef } from './track.ts';

/**
 * Tracks of a Grand Prix (KONZEPT.md, section 4.5): one easy track, two medium
 * ones and a hard one at the end.
 */

/** Difficulty of the races of a Grand Prix. */
export const GRAND_PRIX_LEVELS: readonly Difficulty[] = ['easy', 'medium', 'medium', 'hard'];

/**
 * When the layout has no track of a level, the track with the score nearest to
 * this one takes its place: the easiest, one from the middle, or the hardest.
 */
const LEVEL_SCORE: Readonly<Record<Difficulty, number>> = { easy: -99, medium: 0.6, hard: 99 };

/** Order of the choice. The last race chooses first, so it gets the hardest track also when no track is hard. */
const CHOICE_ORDER: readonly Difficulty[] = ['hard', 'easy', 'medium', 'medium'];

/**
 * Indexes of the tracks of a Grand Prix in the list of the tracks that fit
 * (lobbyTracks), from the easiest to the hardest. When a level has no track,
 * the track with the nearest score takes its place. With fewer than four
 * tracks, the Grand Prix is shorter. The next Grand Prix in the same room (a
 * higher number) gets other tracks, as far as the layout has them.
 */
export function grandPrixTracks(tracks: readonly TrackDef[], number = 0): number[] {
  const free = tracks.map((track, index) => ({ index, level: trackDifficulty(track), score: difficultyScore(track) }));
  const chosen: typeof free = [];
  const levels = CHOICE_ORDER.map((level) => ({ level, tracks: free.filter((t) => t.level === level) }));
  levels.forEach(({ level, tracks: all }, k) => {
    if (free.length === 0) return;
    // Go through the tracks of the level from one Grand Prix to the next.
    const races = CHOICE_ORDER.filter((l) => l === level).length;
    const start = number * races + CHOICE_ORDER.slice(0, k).filter((l) => l === level).length;
    const next = all.map((_, i) => all[(start + i) % all.length]).find((t) => t && free.includes(t));
    const far = (t: (typeof free)[number]): number => Math.abs(t.score - LEVEL_SCORE[level]);
    const track = next ?? free.reduce((a, b) => (far(b) < far(a) ? b : a));
    free.splice(free.indexOf(track), 1);
    chosen.push(track);
  });
  return chosen.sort((a, b) => a.score - b.score).map((t) => t.index);
}
