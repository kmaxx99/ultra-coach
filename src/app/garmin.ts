// Liest die Garmin-Antworten, die der Kurzbefehl an die Adresse hängt.
// Erkannt wird nach Form, nicht nach Schlüsselnamen. Dadurch ist egal, wie die Kurzbefehle-App
// die Antworten verpackt (Wörterbuch, Liste, Text mit mehreren JSON-Objekten hintereinander).
// Verwendete Felder (alle aus dem Feldbericht von Meilenstein 1):
//   Schlaf  dailySleepSummariesByDate: calendarDate, sleepTimeSeconds
//   HRV     hrv/daily: hrvSummaries[].calendarDate, lastNightAvg
//   Tag     v2/dailysummaries: data[].calendarDate, heartRate.restingValue
//   Einheit activities/search: activityId, activityType.typeKey, startTimeLocal, duration (s),
//           distance (m), elevationGain, elevationLoss, hrTimeInZone_1..5 (s),
//           activityName, trainingEffectLabel, aerobicTrainingEffect, anaerobicTrainingEffect
//   Zonen   heartRateZones/v2: sport, trainingMethod, zone1Floor..zone5Floor, maxHeartRateUsed,
//           restingHeartRateUsed, lactateThresholdHeartRateUsed
//   VO2max  maxmet/daily: generic|cycling.calendarDate, vo2MaxPreciseValue, vo2MaxValue
import type { Aktivitaet, Sport, Tageswerte } from "../engine/types";

type Obj = Record<string, unknown>;
const istObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const zahl = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined);
const datum = (v: unknown): string | undefined => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : undefined);

/** Mehrere JSON-Werte hintereinander (so gibt Kurzbefehle Listen aus) einzeln lesen. */
export function parseLocker(text: string): unknown[] {
  const t = text.trim();
  try { return [JSON.parse(t)]; } catch { /* weiter unten stückweise */ }
  const werte: unknown[] = [];
  let tiefe = 0, start = -1, inString = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!;
    if (inString) {
      if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') { inString = true; continue; }
    if (c === "{" || c === "[") { if (tiefe === 0) start = i; tiefe++; }
    else if (c === "}" || c === "]") {
      tiefe--;
      if (tiefe === 0 && start >= 0) { werte.push(JSON.parse(t.slice(start, i + 1))); start = -1; }
    }
  }
  if (!werte.length) throw new Error("Keine lesbaren Daten in der Übergabe.");
  return werte;
}

/** Text aus der Adresse holen: #j= (URL-kodiertes JSON) oder #z= (gzip + Base64). */
export async function leseHash(hash: string): Promise<unknown[] | null> {
  const h = hash.replace(/^#/, "");
  if (h.startsWith("j=")) {
    let text = h.slice(2);
    for (let i = 0; i < 3 && /%[0-9A-Fa-f]{2}/.test(text); i++) {
      try { text = decodeURIComponent(text); } catch { break; }
    }
    return parseLocker(text);
  }
  if (h.startsWith("z=")) {
    let b64 = decodeURIComponent(h.slice(2)).replace(/[^A-Za-z0-9+/=_-]/g, "").replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const strom = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return parseLocker(await new Response(strom).text());
  }
  return null;
}

export function sportAusGarmin(typeKey: string): Sport {
  const k = typeKey.toLowerCase();
  if (k.includes("treadmill")) return "laufband_steigung";
  if (k.includes("trail") || k.includes("hiking") || k.includes("mountaineering")) return "trail";
  if (k.includes("running")) return "lauf";
  if (k.includes("cycling") || k.includes("biking") || k.includes("ride")) return "rad";
  if (k.includes("stair") || k.includes("stepper") || k.includes("floor_climbing")) return "stepper";
  if (k.includes("strength")) return "kraft";
  return "sonstiges";
}

export interface HfZonen { sport: string; methode?: string; untergrenzen: number[]; max?: number; ruhe?: number; schwelle?: number }
export interface GarminDaten { tageswerte: Tageswerte[]; aktivitaeten: Aktivitaet[]; hfZonen: HfZonen[] }

export function werteGarminAus(werte: unknown[]): GarminDaten {
  const tage = new Map<string, Tageswerte>();
  const akts = new Map<string, Aktivitaet>();
  const zonen = new Map<string, HfZonen>();
  const tag = (d: string): Tageswerte => {
    let t = tage.get(d);
    if (!t) { t = { datum: d }; tage.set(d, t); }
    return t;
  };

  const besuche = (v: unknown, tiefe: number): void => {
    if (tiefe > 8) return;
    if (typeof v === "string") {
      const s = v.trim();
      if (s.startsWith("{") || s.startsWith("[")) { try { parseLocker(s).forEach((x) => besuche(x, tiefe + 1)); } catch { /* kein JSON */ } }
      return;
    }
    if (Array.isArray(v)) { v.forEach((x) => besuche(x, tiefe + 1)); return; }
    if (!istObj(v)) return;

    const d = datum(v.calendarDate);
    // Schlaf
    if (d && zahl(v.sleepTimeSeconds) != null) tag(d).schlafS = zahl(v.sleepTimeSeconds);
    // HRV
    if (d && zahl(v.lastNightAvg) != null) tag(d).hrv = zahl(v.lastNightAvg);
    // Ruhepuls (Tageszusammenfassung oder dailyHeartRate)
    if (d && istObj(v.heartRate) && zahl(v.heartRate.restingValue) != null) tag(d).ruhepuls = zahl(v.heartRate.restingValue);
    if (d && zahl(v.restingHeartRate) != null && tage.get(d)?.ruhepuls == null) tag(d).ruhepuls = zahl(v.restingHeartRate);
    // VO2max (maxmet: Objekte generic und cycling mit eigenem calendarDate)
    const vo2 = zahl(v.vo2MaxPreciseValue) ?? zahl(v.vo2MaxValue);
    if (d && vo2 != null) {
      if (String(v.sport ?? "").toUpperCase().includes("CYCL")) tag(d).vo2maxRad = vo2; else tag(d).vo2max = vo2;
    }
    // Pulszonen
    if (zahl(v.zone1Floor) != null && zahl(v.zone5Floor) != null) {
      const sport = typeof v.sport === "string" ? v.sport : "DEFAULT";
      zonen.set(sport, {
        sport, methode: typeof v.trainingMethod === "string" ? v.trainingMethod : undefined,
        untergrenzen: [1, 2, 3, 4, 5].map((i) => zahl(v[`zone${i}Floor`]) ?? 0),
        max: zahl(v.maxHeartRateUsed), ruhe: zahl(v.restingHeartRateUsed), schwelle: zahl(v.lactateThresholdHeartRateUsed),
      });
      return;
    }
    // Einheit
    const typ = istObj(v.activityType) ? v.activityType.typeKey : undefined;
    const start = datum(v.startTimeLocal) ?? datum(v.startTimeGMT);
    if (v.activityId != null && typeof typ === "string" && start && zahl(v.duration) != null) {
      const zonen = [1, 2, 3, 4, 5].map((i) => zahl(v[`hrTimeInZone_${i}`]) ?? 0);
      const dist = zahl(v.distance);
      akts.set(`g-${v.activityId}`, {
        id: `g-${v.activityId}`, quelle: "garmin", datum: start, sport: sportAusGarmin(typ),
        dauerMin: Math.round(zahl(v.duration)! / 60),
        distanzKm: dist ? Math.round(dist / 100) / 10 : undefined,
        hmAuf: zahl(v.elevationGain) != null ? Math.round(zahl(v.elevationGain)!) : undefined,
        hmAb: zahl(v.elevationLoss) != null ? Math.round(zahl(v.elevationLoss)!) : undefined,
        zonenSekunden: zonen.some((s) => s > 0) ? zonen : undefined,
        name: typeof v.activityName === "string" ? v.activityName : undefined,
        effektLabel: typeof v.trainingEffectLabel === "string" ? v.trainingEffectLabel : undefined,
        effektAerob: zahl(v.aerobicTrainingEffect),
        effektAnaerob: zahl(v.anaerobicTrainingEffect),
      });
      return;
    }
    for (const x of Object.values(v)) if (typeof x === "object" || typeof x === "string") besuche(x, tiefe + 1);
  };
  werte.forEach((w) => besuche(w, 0));

  const tageswerte = [...tage.values()].filter((t) => t.hrv != null || t.ruhepuls != null || t.schlafS != null || t.vo2max != null || t.vo2maxRad != null).sort((a, b) => a.datum.localeCompare(b.datum));
  const aktivitaeten = [...akts.values()].sort((a, b) => a.datum.localeCompare(b.datum));
  return { tageswerte, aktivitaeten, hfZonen: [...zonen.values()] };
}

/** Form der Übergabe ohne Werte: je Teil Typ, Anzahl und die ersten Feldnamen. Für die Fehlersuche. */
export function beschreibeForm(werte: unknown[]): string[] {
  const felder = (o: Obj) => Object.keys(o).slice(0, 8).join(", ");
  return werte.map((v, i) => {
    if (Array.isArray(v)) return `${i + 1}. Liste mit ${v.length} Einträgen: ${istObj(v[0]) ? felder(v[0]) : typeof v[0]}`;
    if (istObj(v)) {
      const inner = Object.entries(v).filter(([, x]) => Array.isArray(x)).map(([k, x]) => `${k}[${(x as unknown[]).length}]`).join(", ");
      return `${i + 1}. Objekt: ${felder(v)}${inner ? ` · Listen: ${inner}` : ""}`;
    }
    return `${i + 1}. ${typeof v}`;
  });
}
