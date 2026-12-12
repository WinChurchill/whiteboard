export const SIZE = { now: [360, 500], soon: [268, 234], parked: [268, 116] };
export const GRID = { now: [3, 380, 516], soon: [4, 284, 252], parked: [4, 284, 128] }; // columns, step across, step down
export const SENTENCES = { now: 4, soon: 3, parked: 2 }; // how much of the description each zone shows
export const NOW_MAX = 3;
export const SOON_DAYS = 14, KEEP_DAYS = 60; // first-time placement only; nothing moves by itself afterwards

export const cell = (zone, n) => { const [cols, dx, dy] = GRID[zone]; return { x: (n % cols) * dx, y: Math.floor(n / cols) * dy }; };

export function initialZone(ageDays) {
  if (ageDays > KEEP_DAYS) return null;
  return ageDays <= SOON_DAYS ? 'soon' : 'parked';
}

export function dropIndex(zone, x, y, others) {
  const [cols, dx, dy] = GRID[zone], [w, h] = SIZE[zone];
  if (x === undefined) return others;
  const col = Math.min(cols - 1, Math.max(0, Math.floor((x + w / 2) / dx)));
  const row = Math.max(0, Math.floor((y + h / 2) / dy));
  return Math.min(others, row * cols + col);
}
