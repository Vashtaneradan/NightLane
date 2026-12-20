import { arc, straight, TRACK_WIDTH_MM, type TrackDef } from './track.ts';

/**
 * Fixed test track for prototype M0.
 *
 * Counterclockwise loop, about 360 × 160 mm (the size of two or three phones
 * in a row):
 *   - start straight
 *   - wide 180° turn
 *   - chicane on the back straight
 *   - tight turn: two 90° corners with a short straight between them
 */
export const TEST_TRACK: TrackDef = {
  id: 'm0-test',
  name: 'Testrunde',
  width: TRACK_WIDTH_MM,
  segments: [
    straight(260),
    arc(60, 180, 'left'),
    straight(30),
    arc(60, 30, 'right'),
    arc(60, 30, 'left'),
    arc(60, 30, 'left'),
    arc(60, 30, 'right'),
    straight(110),
    arc(35, 90, 'left'),
    straight(50),
    arc(35, 90, 'left'),
  ],
};
