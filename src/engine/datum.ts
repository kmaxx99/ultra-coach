// Kleine Datumshelfer ohne Zeitzonen-Fallen: gerechnet wird mit UTC-Mitternacht.
export function plusTage(datum: string, n: number): string {
  const d = new Date(datum + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function tageZwischen(von: string, bis: string): number {
  return Math.round((Date.parse(bis + "T00:00:00Z") - Date.parse(von + "T00:00:00Z")) / 86_400_000);
}
/** Montag der Woche (ISO-Woche). */
export function wochenStart(datum: string): string {
  const tag = new Date(datum + "T00:00:00Z").getUTCDay(); // 0 = So
  return plusTage(datum, -((tag + 6) % 7));
}
