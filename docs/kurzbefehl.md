# Kurzbefehl „Ultra Coach“

Der Kurzbefehl holt jeden Morgen die Garmin-Werte der letzten 7 Tage und öffnet damit die App.
Garmin erlaubt keine Abrufe direkt aus Webseiten, deshalb übernimmt das der Kurzbefehl.

Abrufe pro Start: 5 (Token, Schlaf, HRV, Tageswerte, Einheiten).

| # | Aktion | Einstellung |
|---|---|---|
| 1 | Text | dein Garmin-API-Schlüssel |
| 2 | Get Contents of URL | POST `https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token`, Header `Authorization: ApiKey [Text]` |
| 3 | Set Variable | Token |
| 4 | Date | Current Date |
| 5 | Adjust Date | Subtract 7 days |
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
| 18 | Text | `[Schlaf]` `[HRV]` `[Tag]` `[Einheiten]`, jede Variable in einer eigenen Zeile |
| 19 | URL Encode | Text aus 18 |
| 20 | Text | `https://kmaxx99.github.io/ultra-coach/#j=[URL Encoded Text]` |
| 21 | Open URLs | Text aus 20 |

Die App erkennt die Werte an ihrer Form, die Reihenfolge in Aktion 18 ist egal.
Die Adresse mit den Daten wird sofort nach dem Öffnen aus dem Safari-Verlauf ersetzt.
