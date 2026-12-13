# Kurzbefehl „Ultra Coach“

Der Kurzbefehl holt jeden Morgen die Garmin-Werte der letzten 28 Tage und öffnet damit die App.
Garmin erlaubt keine Abrufe direkt aus Webseiten, deshalb übernimmt das der Kurzbefehl.

Abrufe pro Start: 7 (Token, Schlaf, HRV, Tageswerte, Einheiten, Pulszonen, VO2max).

| # | Aktion | Einstellung |
|---|---|---|
| 1 | Text | dein Garmin-API-Schlüssel |
| 2 | Get Contents of URL | POST `https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token`, Header `Authorization: ApiKey [Text]` |
| 3 | Set Variable | Token |
| 4 | Date | Current Date |
| 5 | Adjust Date | Subtract 28 days |
| 6 | Format Date | Custom `yyyy-MM-dd` |
| 7 | Set Variable | Von |
| 8 | Format Date | Current Date, Custom `yyyy-MM-dd` |
| 9 | Set Variable | Bis |
| 10 | Get Contents of URL | `…/sleep-service/sleep/dailySleepSummariesByDate?startDate=[Von]&endDate=[Bis]`, Header `Authorization: Bearer [Token]` |
| 11 | Set Variable | Schlaf |
| 12 | Get Contents of URL | `…/hrv-service/hrv/daily/[Von]/[Bis]` |
| 13 | Set Variable | HRV |
| 14 | Get Contents of URL | `…/usersummary-service/v2/dailysummaries?startDate=[Von]&endDate=[Bis]` |
| 15 | Set Variable | Tag |
| 16 | Get Contents of URL | `…/activitylist-service/activities/search/activities?start=0&limit=20&startDate=[Von]&endDate=[Bis]` |
| 17 | Set Variable | Einheiten |
| 18 | Get Contents of URL | `…/biometric-service/heartRateZones/v2` |
| 19 | Set Variable | Zonen |
| 20 | Get Contents of URL | `…/metrics-service/metrics/maxmet/daily/[Von]/[Bis]` |
| 21 | Set Variable | VO2 |
| 22 | Text | `[Schlaf]` `[HRV]` `[Tag]` `[Einheiten]` `[Zonen]` `[VO2]`, jede Variable in einer eigenen Zeile |
| 23 | URL Encode | Text aus 22 |
| 24 | Text | `https://kmaxx99.github.io/ultra-coach/#j=[URL Encoded Text]` |
| 25 | Open URLs | Text aus 24 |

Die App erkennt die Werte an ihrer Form, die Reihenfolge in Aktion 18 ist egal.
Die Adresse mit den Daten wird sofort nach dem Öffnen aus dem Safari-Verlauf ersetzt.
