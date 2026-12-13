import { describe, expect, it } from "vitest";
import { parseLocker, sportAusGarmin, werteGarminAus } from "../src/app/garmin";

// Nachgebaute Garmin-Antworten mit den Feldnamen aus dem Feldbericht (Meilenstein 1), Werte erfunden.
const schlaf = [
  { calendarDate: "2027-01-19", sleepTimeSeconds: 26100, deepSleepSeconds: 5000, sleepNeed: { calendarDate: "2027-01-19", actual: 480 } },
  { calendarDate: "2027-01-20", sleepTimeSeconds: 20500, avgHeartRate: 49 },
];
const hrv = { hrvSummaries: [
  { calendarDate: "2027-01-19", lastNightAvg: 61, weeklyAvg: 60, status: "BALANCED", baseline: { lowUpper: 52 } },
  { calendarDate: "2027-01-20", lastNightAvg: 55, weeklyAvg: 59 },
] };
const tag = { data: [
  { calendarDate: "2027-01-19", heartRate: { restingValue: 49, minValue: 45, maxValue: 160 }, stress: { avgLevel: 25 } },
  { calendarDate: "2027-01-20", heartRate: { restingValue: 53 } },
] };
const akt = [
  { activityId: 111, activityType: { typeKey: "trail_running", typeId: 6 }, startTimeLocal: "2027-01-17 09:05:00", startTimeGMT: "2027-01-17 08:05:00",
    duration: 8130.5, distance: 14230.2, elevationGain: 512.4, elevationLoss: 498.9, hrTimeInZone_1: 1200, hrTimeInZone_2: 5400, hrTimeInZone_3: 1300, hrTimeInZone_4: 200, hrTimeInZone_5: 0 },
  { activityId: 112, activityType: { typeKey: "indoor_cycling" }, startTimeLocal: "2027-01-19 18:30:00", duration: 3300, distance: 0, elevationGain: null },
];

const erwarteAlles = (g: ReturnType<typeof werteGarminAus>) => {
  expect(g.tageswerte).toEqual([
    { datum: "2027-01-19", schlafS: 26100, hrv: 61, ruhepuls: 49 },
    { datum: "2027-01-20", schlafS: 20500, hrv: 55, ruhepuls: 53 },
  ]);
  expect(g.aktivitaeten).toEqual([
    { id: "g-111", quelle: "garmin", datum: "2027-01-17", sport: "trail", dauerMin: 136, distanzKm: 14.2, hmAuf: 512, hmAb: 499, zonenSekunden: [1200, 5400, 1300, 200, 0], name: undefined, effektLabel: undefined, effektAerob: undefined, effektAnaerob: undefined },
    { id: "g-112", quelle: "garmin", datum: "2027-01-19", sport: "rad", dauerMin: 55, distanzKm: undefined, hmAuf: undefined, hmAb: undefined, zonenSekunden: undefined, name: undefined, effektLabel: undefined, effektAerob: undefined, effektAnaerob: undefined },
  ]);
};

describe("Garmin-Übergabe aus dem Kurzbefehl", () => {
  it("Wörterbuch mit verschachtelten Antworten", () => {
    erwarteAlles(werteGarminAus(parseLocker(JSON.stringify({ schlaf, hrv, tag, akt }))));
  });
  it("Antworten als Text-Werte im Wörterbuch", () => {
    const text = JSON.stringify({ schlaf: JSON.stringify(schlaf), hrv: JSON.stringify(hrv), tag: JSON.stringify(tag), akt: JSON.stringify(akt) });
    erwarteAlles(werteGarminAus(parseLocker(text)));
  });
  it("Listen als Objekte untereinander, wie Kurzbefehle sie ausgibt", () => {
    const text = [...schlaf, hrv, tag, ...akt].map((x) => JSON.stringify(x, null, 2)).join("\n");
    erwarteAlles(werteGarminAus(parseLocker(text)));
  });
  it("Reihenfolge und Doppelungen ändern nichts", () => {
    erwarteAlles(werteGarminAus(parseLocker(JSON.stringify([akt, tag, hrv, schlaf, akt]))));
  });
  it("Fehlerhafte Übergabe wird gemeldet", () => {
    expect(() => parseLocker("nichts")).toThrow(/Keine lesbaren Daten/);
  });
  it("Sportarten", () => {
    expect(sportAusGarmin("treadmill_running")).toBe("laufband_steigung");
    expect(sportAusGarmin("running")).toBe("lauf");
    expect(sportAusGarmin("hiking")).toBe("trail");
    expect(sportAusGarmin("virtual_ride")).toBe("rad");
    expect(sportAusGarmin("stair_climbing")).toBe("stepper");
    expect(sportAusGarmin("strength_training")).toBe("kraft");
    expect(sportAusGarmin("yoga")).toBe("sonstiges");
  });
});

describe("Trainingseffekt aus Garmin", () => {
  it("übernimmt Name, Effekt-Label und Effektwerte", () => {
    const g = werteGarminAus([{ activityId: 9, activityType: { typeKey: "running" }, startTimeLocal: "2027-01-10 08:00:00", duration: 3600,
      activityName: "Frankfurt Laufen", trainingEffectLabel: "AEROBIC_BASE", aerobicTrainingEffect: 2.8, anaerobicTrainingEffect: 0.3 }]);
    expect(g.aktivitaeten[0]).toMatchObject({ name: "Frankfurt Laufen", effektLabel: "AEROBIC_BASE", effektAerob: 2.8, effektAnaerob: 0.3 });
  });
});

describe("Pulszonen und VO2max", () => {
  it("liest Pulszonen je Sportart und VO2max allgemein und Rad", () => {
    const g = werteGarminAus([
      [{ sport: "DEFAULT", trainingMethod: "HR_RESERVE", zone1Floor: 110, zone2Floor: 128, zone3Floor: 146, zone4Floor: 163, zone5Floor: 178, maxHeartRateUsed: 195, restingHeartRateUsed: 47, lactateThresholdHeartRateUsed: 172 }],
      [{ generic: { calendarDate: "2027-01-10", sport: "RUNNING", vo2MaxPreciseValue: 52.4, vo2MaxValue: 52 }, cycling: { calendarDate: "2027-01-10", sport: "CYCLING", vo2MaxValue: 50 } }],
    ]);
    expect(g.hfZonen).toEqual([{ sport: "DEFAULT", methode: "HR_RESERVE", untergrenzen: [110, 128, 146, 163, 178], max: 195, ruhe: 47, schwelle: 172 }]);
    expect(g.tageswerte).toEqual([{ datum: "2027-01-10", vo2max: 52.4, vo2maxRad: 50 }]);
  });
});
