/**
 * Points and overall ranking of a series of races (KONZEPT.md, section 4.5):
 * a Grand Prix, or single races one after the other until the host goes back
 * to the lobby.
 */

/** Points for the places 1 to 6. A car that does not finish gets no points. */
export const RACE_POINTS = [10, 7, 5, 3, 2, 1] as const;

/** Points for a place in a race. 0 = did not finish. */
export function racePoints(place: number): number {
  return RACE_POINTS[place - 1] ?? 0;
}

/** Result of one race: the players from the first to the last, also those that did not finish (place 0). */
export type SeriesRace = readonly { player: string; place: number }[];

/** One line of the overall ranking. */
export interface Standing {
  player: string;
  /** Place in each race so far: 0 = did not finish, null = did not drive this race. */
  places: (number | null)[];
  points: number;
  /** Overall place, from 1. */
  place: number;
  /** Overall place before the last race, or 0 when this was the first race of the player. */
  before: number;
}

/**
 * Overall ranking after the last race, for the players of this race. A player
 * who left the room before it is no longer in the ranking. With the same
 * points, the better place in the last race counts. So each place is there
 * only one time.
 */
export function standings(races: readonly SeriesRace[]): Standing[] {
  const last = races[races.length - 1] ?? [];
  const order = ranking(races, last.map((r) => r.player));
  const before = ranking(
    races.slice(0, -1),
    last.map((r) => r.player).filter((id) => races.slice(0, -1).some((race) => race.some((r) => r.player === id))),
  );
  return order.map((player, i) => {
    const places = races.map((race) => race.find((r) => r.player === player)?.place ?? null);
    return { player, places, points: sum(places), place: i + 1, before: before.indexOf(player) + 1 };
  });
}

function sum(places: readonly (number | null)[]): number {
  return places.reduce<number>((all, place) => all + racePoints(place ?? 0), 0);
}

/** Player ids from the first to the last of the overall ranking. */
function ranking(races: readonly SeriesRace[], players: readonly string[]): string[] {
  const points = new Map(players.map((id) => [id, sum(races.map((race) => race.find((r) => r.player === id)?.place ?? null))]));
  // The latest race with one of the two players decides. A player who is not in it is behind.
  const at = (race: SeriesRace, id: string): number => {
    const i = race.findIndex((r) => r.player === id);
    return i < 0 ? race.length : i;
  };
  return [...players].sort((a, b) => {
    const more = (points.get(b) ?? 0) - (points.get(a) ?? 0);
    if (more !== 0) return more;
    for (let k = races.length - 1; k >= 0; k--) {
      const race = races[k] as SeriesRace;
      const diff = at(race, a) - at(race, b);
      if (diff !== 0) return diff;
    }
    return 0;
  });
}
