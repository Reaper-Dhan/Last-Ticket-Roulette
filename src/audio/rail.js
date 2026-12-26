// The one clock the carriage and the score both lean on.
export const PERIOD = 1.62; // seconds between rail joints at line speed
export const PULSE = PERIOD / 2; // the score's grid

// next grid line at or after t
export const onRail = (t, unit = PERIOD) => Math.ceil((t - 0.2) / unit) * unit + 0.2;
