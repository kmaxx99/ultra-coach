// Gemeinsame Typen der Regelengine. Datumswerte sind immer 'YYYY-MM-DD' (lokales Datum).

export type Sport = "lauf" | "trail" | "rad" | "stepper" | "laufband_steigung" | "kraft" | "sonstiges" | "ruhe";
export type Zone = "Z1" | "Z2" | "Z3" | "Z4" | "Z5";
export type Krankheit = "keins" | "leicht" | "deutlich";
export type Ampel = "gruen" | "gelb" | "rot";
export type Status = "geplant" | "erledigt" | "geaendert" | "ausgelassen" | "abgebrochen" | "verschoben" | "gestrichen";

export interface CheckIn {
  datum: string;
  schmerz: boolean;
  schmerzOrt?: string;          // z. B. "knie", "achillessehne"
  schmerzStaerke?: number;      // 0..10
  krankheit: Krankheit;
  fieber?: boolean;
  warnzeichen?: boolean;        // Brustschmerz, Herzrasen in Ruhe
  beine: number;                // 1..5
  motivation: number;           // 1..5
  gefuehl?: number;             // Regler 0..100
  zeitbudgetMin?: number;
}

export interface Tageswerte {
  datum: string;
  ruhepuls?: number;
  hrv?: number;                 // nächtlicher Schnitt (ms)
  schlafS?: number;
  vo2max?: number;              // Garmin VO2max allgemein (Laufen)
  vo2maxRad?: number;           // Garmin VO2max Rad
}

export interface Aktivitaet {
  id?: string;
  quelle?: "garmin" | "manuell";
  datum: string;
  sport: Sport;
  dauerMin: number;
  distanzKm?: number;
  hmAuf?: number;
  hmAb?: number;
  zonenSekunden?: number[];     // Z1..Z5
  rpe?: number;                 // 1..10
  name?: string;                // Name aus Garmin
  effektLabel?: string;         // Garmin trainingEffectLabel, z. B. AEROBIC_BASE
  effektAerob?: number;         // Garmin aerobicTrainingEffect 0..5
  effektAnaerob?: number;       // Garmin anaerobicTrainingEffect 0..5
}

export interface Einheit {
  id: string;
  datum: string;
  sport: Sport;
  titel: string;
  dauerMin: number;
  zone: Zone | "Z1-Z2" | "-";
  istSchluessel: boolean;
  distanzKm?: number;
  hmAuf?: number;
  struktur?: string[];
  ziel?: string;
  status: Status;
  herkunft: "makroplan" | "tagessteuerung";
}

export interface RegelTreffer {
  regel: string;                // Kennung, z. B. "hrv_und_ruhepuls"
  beschreibung: string;         // lesbar, mit konkreten Werten
  wirkung: string;              // was die Regel verändert hat
}

export interface Empfehlung {
  datum: string;
  einheit: Einheit;
  geplant?: Einheit;            // was ursprünglich geplant war
  regeln: RegelTreffer[];
  datenlage: Ampel;
  hinweise: string[];
  arztHinweis: boolean;
}
