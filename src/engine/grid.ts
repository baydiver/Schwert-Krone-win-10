/**
 * Geometrie des Schlachtfelds: gerade Reihen und Glieder, Bewegung in acht Richtungen.
 * Schräge Schritte sind anderthalbmal so lang wie gerade; daraus ergeben sich annähernd
 * kreisförmige Reichweiten.
 */

/** Länge eines schrägen Schritts */
export const DIAGONAL = 1.5;

const cache = new Map<string, number[][]>();

/** Nachbarliste aller Felder (bis zu acht je Feld), zuerst die geraden, dann die schrägen. */
export function gridAdjacency(width: number, height: number): number[][] {
  const key = `${width}x${height}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const dirs = [
    [1, 0], [0, -1], [-1, 0], [0, 1],
    [1, -1], [-1, -1], [-1, 1], [1, 1],
  ];
  const adj: number[][] = [];
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const list: number[] = [];
      for (const [dc, dr] of dirs) {
        const c = col + dc;
        const r = row + dr;
        if (c >= 0 && c < width && r >= 0 && r < height) list.push(r * width + c);
      }
      adj.push(list);
    }
  }
  cache.set(key, adj);
  return adj;
}

/** Liegen zwei benachbarte Felder schräg zueinander? */
export function isDiagonal(width: number, a: number, b: number): boolean {
  return a % width !== b % width && Math.floor(a / width) !== Math.floor(b / width);
}

/** Entfernung in Feldern (schräge Schritte zählen anderthalbfach, abgerundet). */
export function gridDistance(width: number, a: number, b: number): number {
  const dx = Math.abs((a % width) - (b % width));
  const dy = Math.abs(Math.floor(a / width) - Math.floor(b / width));
  return Math.floor(Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy));
}
