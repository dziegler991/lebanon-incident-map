# Lebanon Incident Map

An open-source web map of protests, road closures and security incidents in Lebanon, built from posts on Lebanese news channels and from reports submitted by people on the ground.

- **Every point is sourced.** Each marker lists the posts it came from, with the outlet, the time and a link to the post (and to the original on X when the channel mirrors one).
- **Dated, with a date filter.** Quick ranges (24 h, 3 days, 7 days, 30 days, all) or any from/to range. Times are shown in Beirut time. A small per-day histogram shows activity over the selected range.
- **De-duplicated.** Posts from different outlets (or repeats from the same outlet) that describe the same event — same type, within about 3 km, close in time, similar wording — are merged into one incident that lists all of its sources.
- **Several basemaps:** light, muted streets, dark, OpenStreetMap, satellite (with place labels) and terrain.
- **Community reports.** Anyone can add a protest or incident as *confirmed* or *tentative* (planned, called for or unconfirmed) by clicking the map. Reports are drawn as diamonds — solid for confirmed, dashed outline for tentative — and are clearly labelled as not independently verified.
- **Exports:** the current map view as a PNG (with title, date range and counts), and the filtered data as GeoJSON or CSV.

## Sources

| Source | How it is read |
| --- | --- |
| MTV Lebanon | Public Telegram channel [@MTVLebanonNews](https://t.me/s/MTVLebanonNews) |
| Daleel Beiruty | Its WhatsApp channel, via the live channel mirror on [daleelbeiruty.com](https://daleelbeiruty.com). The mirror only shows a time of day, so the date is inferred (shown as "approx."). |
| 961 News | WhatsApp channel only; it has no public web feed. Import posts with \`scripts/import-whatsapp.mjs\` (below). |
| National News Agency (NNA) | Public Telegram channel [@nna_leb](https://t.me/s/nna_leb) |
| LBCI | Public Telegram channel [@LBCI_NEWS](https://t.me/s/LBCI_NEWS) |
| Lebanon Debate | Public Telegram channel [@LebanonDebate](https://t.me/s/LebanonDebate) |

Sources are configured in \`lib/sources.js\`. Adding another public Telegram channel is one line.

## How it works

\`\`\`
api/incidents.js   GET  — refreshes the sources (at most every 8 minutes), stores matching posts, returns merged incidents + community reports
api/reports.js     POST — saves a community report (validated, located inside Lebanon, rate-limited per connection)
lib/core.js        parsing, classification (Arabic + English keywords), geocoding, de-duplication
lib/gazetteer.js   ~3,900 Lebanese places: GeoNames (CC BY 4.0) plus a curated list of neighbourhoods and protest landmarks
public/            the front end — plain HTML/CSS/JS with Leaflet, no build step
scripts/           backfill, WhatsApp import, gazetteer rebuild
supabase/schema.sql
\`\`\`

**Classification.** A post is kept only if it matches an incident type (protest/sit-in, road closure, air strike/shelling, explosion, shooting/clash, security operation, fire/accident) *and* names a place in Lebanon. Posts about events abroad are dropped. Interviews and statements are skipped.

**Location.** The marker goes on the most specific place named — a landmark or neighbourhood (e.g. Riad al-Solh, Ring bridge, Airport Road) or a town centre. It is not an exact address. The popup says how precise the location is.

This is keyword- and gazetteer-based, so expect some misplaced or misclassified points. Corrections to the keyword lists and place names in \`lib/core.js\` / \`scripts/curated-places.json\` are welcome.

## Run your own

1. Create a Supabase project and run \`supabase/schema.sql\` in the SQL editor.
2. Deploy to Vercel (import the repo; no build settings needed) with two environment variables:
   - \`SUPABASE_URL\` — e.g. \`https://xyz.supabase.co\`
   - \`SUPABASE_SECRET_KEY\` — the project's secret (service role) key. It is only used server-side.
3. Optional: backfill history — \`SUPABASE_URL=… SUPABASE_SECRET_KEY=… node scripts/backfill.mjs 30\`

Local development: \`npx vercel dev\`.

### Importing WhatsApp channels or groups

WhatsApp has no public API for channels or community groups. To add posts from one (e.g. 961 News), export the chat from WhatsApp (*Export chat → Without media*) and run:

\`\`\`
SUPABASE_URL=… SUPABASE_SECRET_KEY=… node scripts/import-whatsapp.mjs export.txt 961
\`\`\`

Messages are classified, geocoded and de-duplicated like the live sources. Set \`EXPORT_DAY_FIRST=1\` if your export uses day/month dates that the script can't detect.

### Moderating community reports

Reports are stored in \`lebmap_reports\`. Set \`hidden = true\` on a row to remove it from the map.

## Licence

Code: MIT. Place data: © GeoNames (CC BY 4.0). Map tiles: © OpenStreetMap contributors, CARTO, Esri, OpenTopoMap. Post text belongs to the respective outlets and is shown with a link back to each post.
