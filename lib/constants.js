export const DEFAULT_SEAT_COUNT = 9;
export const DEFAULT_SMALL_BLIND = 1;
export const DEFAULT_BIG_BLIND = 2;
export const DEFAULT_BUY_IN = 100;
export const DEFAULT_STRADDLE_MULTIPLIER = 2;
// Chip-denomination quick-raise buttons default to multiples of the big blind rather than fixed dollar amounts,
// so the same defaults make sense regardless of what currency/stakes the host is actually playing for (a $2 USD
// game and a HK$50 game both get a sensible small-to-large spread without any currency-specific hardcoding).
export const DEFAULT_CHIP_DENOM_MULTIPLIERS = [1, 2, 5, 10];
