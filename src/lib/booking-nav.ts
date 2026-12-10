export type AutoStep = 'wait' | 'select' | 'advance' | 'stop';

/**
 * Tras elegir un servicio, el calendario salta al primer mes con huecos libres.
 * IMPORTANTE: solo se decide cuando los datos del mes visible YA se han cargado; si no, un mes aún sin cargar
 * parece «vacío» y el calendario saltaba al mes siguiente (p. ej. de diciembre a enero).
 */
export function nextAutoStep(o: { loadedKey: string | null; currentKey: string; availableCount: number; cursorIdx: number; limitIdx: number }): AutoStep {
  if (o.loadedKey !== o.currentKey) return 'wait';
  if (o.availableCount > 0) return 'select';
  return o.cursorIdx < o.limitIdx ? 'advance' : 'stop';
}
