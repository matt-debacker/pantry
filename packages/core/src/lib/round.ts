/** Rounds to 3 decimals, as amounts are stored, which also clears float noise. */
export const roundTo3Decimals = (value: number) => Math.round(value * 1000) / 1000
