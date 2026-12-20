import type { GameState, LogKind } from './types';

export function addLog(s: GameState, kind: LogKind, text: string, nations: number[] = []): void {
  s.log.push({ turn: s.turn, kind, text, nations });
  if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
}
