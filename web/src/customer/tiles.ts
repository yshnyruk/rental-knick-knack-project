/** Bento rhythm from the design (C-01, C-11): 2×2, 1, 1, 2×1, 1, 1 … */
export const tileSize = (i: number) => (i % 6 === 0 ? 'n-tile--2x2' : i % 6 === 3 ? 'n-tile--2x1' : '');
