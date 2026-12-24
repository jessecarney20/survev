/** the admin menu can hold the light at one time of day, on this screen only (daylight.ts) */
export const TIMES_OF_DAY = ["auto", "day", "golden", "night"] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];
export const timeOfDay = { value: "auto" as TimeOfDay };
