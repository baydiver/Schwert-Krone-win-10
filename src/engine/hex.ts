/**
 * Hex-Geometrie für eine Karte mit "spitzen" Sechsecken (pointy-top) im
 * "odd-r"-Versatz: ungerade Zeilen sind um eine halbe Breite nach rechts verschoben.
 */
export const SQRT3 = Math.sqrt(3);

const EVEN_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1],
];
const ODD_DIRS: ReadonlyArray<readonly [number, number]> = [
  [1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1],
];

const adjacencyCache = new Map<string, number[][]>();

/** Nachbarliste aller Felder einer Karte (wird pro Kartengröße zwischengespeichert). */
export function adjacency(width: number, height: number): number[][] {
  const key = `${width}x${height}`;
  const cached = adjacencyCache.get(key);
  if (cached) return cached;
  const adj: number[][] = [];
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const dirs = row & 1 ? ODD_DIRS : EVEN_DIRS;
      const list: number[] = [];
      for (const [dc, dr] of dirs) {
        const c = col + dc;
        const r = row + dr;
        if (c >= 0 && c < width && r >= 0 && r < height) list.push(r * width + c);
      }
      adj.push(list);
    }
  }
  adjacencyCache.set(key, adj);
  return adj;
}

export function toCube(col: number, row: number): [number, number, number] {
  const x = col - (row - (row & 1)) / 2;
  const z = row;
  return [x, -x - z, z];
}

export function hexDistance(width: number, a: number, b: number): number {
  const [ax, ay, az] = toCube(a % width, Math.floor(a / width));
  const [bx, by, bz] = toCube(b % width, Math.floor(b / width));
  return Math.max(Math.abs(ax - bx), Math.abs(ay - by), Math.abs(az - bz));
}

/** Mittelpunkt eines Feldes in Pixeln (ohne Kamera), size = Außenradius. */
export function tileCenter(col: number, row: number, size: number): [number, number] {
  return [size * SQRT3 * (col + 0.5 * (row & 1)) + (size * SQRT3) / 2, size * 1.5 * row + size];
}

/** Umrechnung eines Pixelpunkts (ohne Kamera) in Spalte/Zeile. */
export function pixelToTile(px: number, py: number, size: number): [number, number] {
  const x = px - (size * SQRT3) / 2;
  const y = py - size;
  const q = ((SQRT3 / 3) * x - (1 / 3) * y) / size;
  const r = ((2 / 3) * y) / size;
  // Würfelkoordinaten runden
  let cx = q;
  let cz = r;
  let cy = -cx - cz;
  let rx = Math.round(cx);
  let ry = Math.round(cy);
  let rz = Math.round(cz);
  const dx = Math.abs(rx - cx);
  const dy = Math.abs(ry - cy);
  const dz = Math.abs(rz - cz);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  const row = rz;
  const col = rx + (rz - (rz & 1)) / 2;
  return [col, row];
}

/** Eckpunkte eines Sechsecks (pointy-top) um einen Mittelpunkt. */
export function hexCorners(cx: number, cy: number, size: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push([cx + size * Math.cos(angle), cy + size * Math.sin(angle)]);
  }
  return pts;
}

/**
 * Index der gemeinsamen Kante zwischen Feld a und seinem Nachbarn b,
 * passend zu hexCorners: Kante i verbindet Ecke i und Ecke i+1.
 */
export function sharedEdge(width: number, a: number, b: number): number {
  const col = a % width;
  const row = Math.floor(a / width);
  const dirs = row & 1 ? ODD_DIRS : EVEN_DIRS;
  const bc = b % width;
  const br = Math.floor(b / width);
  for (let d = 0; d < 6; d++) {
    if (col + dirs[d][0] === bc && row + dirs[d][1] === br) {
      // Richtungen d: 0=O, 1=NO, 2=NW, 3=W, 4=SW, 5=SO.
      // Kante i (zwischen Ecke i und i+1) zeigt nach 60·i Grad (y nach unten):
      // Kante 0 = O, 1 = SO, 2 = SW, 3 = W, 4 = NW, 5 = NO.
      return [0, 5, 4, 3, 2, 1][d];
    }
  }
  return -1;
}
