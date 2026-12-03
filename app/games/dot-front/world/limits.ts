import { countries } from "./geography";

/** Each country has its own cap; another country's armies never use it. */
export const MAX_COUNTRY_UNITS = 600;
/** Structural validation bound, not a shared recruitment allowance. */
export const MAX_WORLD_UNITS = countries.length * MAX_COUNTRY_UNITS;
