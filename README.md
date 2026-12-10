# Lebanon Incident Map

An open-source web map of protests, road closures and security incidents in Lebanon, built from posts on Lebanese news channels and from reports submitted by people on the ground.

- **Every point is sourced.** Each marker lists the posts it came from, with the outlet, the time and a link to the post (and to the original on X when the channel mirrors one).
- **Close to real time.** Sources are pulled whenever the stored data is more than 3 minutes old, every 5 minutes by a scheduled GitHub Action (`.github/workflows/refresh.yml`), and on demand with **Refresh sources**. Open pages check every 2 minutes, announce new items and highlight them on the map.
- **Dated, with a date filter.** Quick ranges (Today in Beirut time, 24 h, 3 days, 7 days, 30 days, all) or any from/to range. Times are shown in Beirut time. A small per-day histogram shows activity over the selected range. One click narrows the map to protests and road closures.
- **De-duplicated, with possible duplicates flagged.** Posts from different outlets (or repeats from the same outlet) that describe the same event — same type, within about 3 km, close in time, similar wording — are merged into one incident that lists all of its sources. Incidents that were *not* merged but are within 6 km and 8 hours of each other, from different outlets or with partly similar wording, are flagged as possible duplicates and linked to each other, with a filter to review them.
- **Transparent locations, with corrections.** Each popup has a *Why here* note quoting the words that placed the point and the place list they matched. Anyone can drag a point to the right place; corrections apply for everyone, are labelled, and keep the automatic placement for reference. A full explanation is on the site under *How locations are found*.
- **Translation.** Each post has a Translate button (English, French or Arabic), using Google Translate's web endpoint with MyMemory as a fallback.
- **Photos and videos.** Media attached to Telegram posts is shown in the popup, and *Show post with media* opens Telegram's own embed of the post.
- **Several basemaps:** light, streets, dark, OpenStreetMap, satellite (with place labels) and terrain.
- **Community reports.** Anyone can add a protest or incident as *confirmed* or *tentative* (planned, called for or unconfirmed) by clicking the map. Reports are drawn as diamonds — solid for confirmed, dashed outline for tentative — and are clearly labelled as not independently verified.
- **Exports:** the current map view as a PNG (with title, date range and counts), and the filtered data as Excel (.xlsx with Incidents, Posts, Community reports and About sheets), CSV or GeoJSON.

## Sources

| Source | How it is read |
| --- | --- |
| MTV Lebanon | Public Telegram channel [@MTVLebanonNews](https://t.me/s/MTVLebanonNews) |
| Daleel Beiruty | Its WhatsApp channel, via the live channel mirror on [daleelbeiruty.com](https://daleelbeiruty.com). The mirror only shows a time of day, so the date is inferred (shown as "approx."). |
| 961 News | WhatsApp channel only; it has no public web feed. Import posts with `scripts/import-whatsapp.mjs` (below). |
| National News Agency (NNA) | Public Telegram channel [@nna_leb](https://t.me/s/nna_leb) |
| LBCI | Public Telegram channel [@LBCI_NEWS](https://t.me/s/LBCI_NEWS) |
| Lebanon Debate | Public Telegram channel [@LebanonDebate](https://t.me/s/LebanonDebate) |

Sources are configured in `lib/sources.js`. Adding another public Telegram channel is one line.

## How it works

```
api/incidents.js   GET  — refreshes the sources when data is >3 min old (or ?refresh=1, at most every 30 s), applies location corrections, returns merged incidents + community reports
api/corrections.js POST — saves a location correction (drag and drop), inside Lebanon, rate-limited
api/translate.js   POST — machine translation of a post
api/reports.js     POST — saves a community report (validated, located inside Lebanon, rate-limited per connection)
lib/core.js        parsing, classification (Arabic + English keywords), geocoding, de-duplication
lib/gazetteer.js   ~3,900 Lebanese places: GeoNames (CC BY 4.0) plus a curated list of neighbourhoods and protest landmarks
public/            the front end — plain HTML/CSS/JS with Leaflet, no build step
scripts/           backfill, WhatsApp import, gazetteer rebuild
supabase/schema.sql
```

**Classification.** A post is kept only if it matches an incident type (protest/sit-in, road closure, air strike/shelling, explosion, shooting/clash, security operation, fire/accident) *and* names a place in Lebanon. Posts about events abroad are dropped. Interviews and statements are skipped.

**Location.** The marker goes on the most specific place named — a landmark or neighbourhood (e.g. Riad al-Solh, Ring bridge, Airport Road) or a town centre. It is not an exact address. Arabic spellings are normalised; names that are also ordinary words only count after a place word such as "في"; when several villages share a name, the one nearest the other places in the post is used; "<neighbourhood> in <town>" goes to the town; digest posts are split into headlines. Points that only name a district or region are drawn hollow and can be hidden. The popup says which words placed the point and how precise it is.

This is keyword- and gazetteer-based, so expect some misplaced or misclassified points. Corrections to the keyword lists and place names in `lib/core.js` / `lib/curated-places.js` are welcome.

## Run your own

1. Create a Supabase project and run `supabase/schema.sql` in the SQL editor.
2. Deploy to Vercel (import the repo; no build settings needed) with two environment variables:
   - `SUPABASE_URL` — e.g. `https://xyz.supabase.co`
   - `SUPABASE_SECRET_KEY` — the project's secret (service role) key. It is only used server-side.
3. Optional: backfill history — `SUPABASE_URL=… SUPABASE_SECRET_KEY=… node scripts/backfill.mjs 30`

Local development: `npx vercel dev`.

### Importing WhatsApp channels or groups

WhatsApp has no public API for channels or community groups. To add posts from one (e.g. 961 News), export the chat from WhatsApp (*Export chat → Without media*) and run:

```
SUPABASE_URL=… SUPABASE_SECRET_KEY=… node scripts/import-whatsapp.mjs export.txt 961
```

Messages are classified, geocoded and de-duplicated like the live sources. Set `EXPORT_DAY_FIRST=1` if your export uses day/month dates that the script can't detect.

### Moderating community reports and corrections

Reports are stored in `lebmap_reports` and location corrections in `lebmap_corrections`. Set `hidden = true` on a row to remove it from the map (a hidden correction restores the previous position).

## Licence

Code: MIT. Place data: © GeoNames (CC BY 4.0). Map tiles: © OpenStreetMap contributors, Esri, OpenTopoMap. Excel export: SheetJS (Apache 2.0). Post text belongs to the respective outlets and is shown with a link back to each post.
