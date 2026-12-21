import { shallowRef } from 'vue';

/**
 * Picture of the track on this device at the end of the race, as a data URL.
 * The result shows it dim in the background. Null before the first race and
 * during a race.
 */
export const trackShot = shallowRef<string | null>(null);
