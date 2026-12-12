// Wochen-Umplanung nach ausgelassenen Einheiten.
// Grundsätze: nur die laufende Woche wird angefasst, nichts wird nachgeholt oder verdichtet,
// eine verpasste Schlüsseleinheit darf höchstens einmal auf einen späteren lockeren Tag rutschen,
// und nie direkt neben eine andere Schlüsseleinheit.
import type { Einheit } from "./types";
import { plusTage, wochenStart } from "./datum";

export interface Umplanung { plan: Einheit[]; aenderungen: string[] }

const VERPASST = new Set(["ausgelassen", "abgebrochen"]);

export function planeWocheUm(plan: Einheit[], heute: string): Umplanung {
  const montag = wochenStart(heute);
  const sonntag = plusTage(montag, 6);
  const neu = plan.map((e) => ({ ...e }));
  const aenderungen: string[] = [];
  const inWoche = (e: Einheit) => e.datum >= montag && e.datum <= sonntag;
  const aktiv = (e: Einheit) => e.status !== "gestrichen" && e.status !== "verschoben" && !VERPASST.has(e.status);
  const schluesselAm = (d: string) => neu.some((e) => e.datum === d && e.istSchluessel && aktiv(e));

  const verpasst = neu.filter((e) => inWoche(e) && e.datum < heute && VERPASST.has(e.status));
  for (const v of verpasst) {
    if (!v.istSchluessel) {
      aenderungen.push(`${v.datum}: „${v.titel}“ verpasst. Wird nicht nachgeholt.`);
      continue;
    }
    const ziel = neu
      .filter((e) => inWoche(e) && e.datum >= heute && e.status === "geplant" && !e.istSchluessel && e.sport !== "ruhe")
      .filter((e) => !schluesselAm(plusTage(e.datum, -1)) && !schluesselAm(plusTage(e.datum, 1)))
      .sort((a, b) => a.datum.localeCompare(b.datum))[0];
    if (!ziel) {
      aenderungen.push(`${v.datum}: Schlüsseleinheit „${v.titel}“ verpasst. Kein passender Tag frei, sie entfällt.`);
      continue;
    }
    ziel.status = "gestrichen";
    v.status = "verschoben";
    neu.push({ ...v, id: `${v.id}-verschoben`, datum: ziel.datum, status: "geplant", herkunft: "tagessteuerung" });
    aenderungen.push(`${v.datum}: Schlüsseleinheit „${v.titel}“ auf ${ziel.datum} verschoben, „${ziel.titel}“ entfällt dafür.`);
  }
  neu.sort((a, b) => a.datum.localeCompare(b.datum) || a.id.localeCompare(b.id));
  return { plan: neu, aenderungen };
}

/** Die gültige Einheit eines Tages (ohne gestrichene oder verschobene). */
export function einheitAm(plan: Einheit[], datum: string): Einheit | undefined {
  return plan.find((e) => e.datum === datum && e.status !== "gestrichen" && e.status !== "verschoben");
}
