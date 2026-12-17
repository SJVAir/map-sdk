# Pesticide Sprays layer (spray notices)

_2026-12-16._ The main design of the "Pesticide Sprays" map layer. monitor-map's short spec
`docs/superpowers/specs/2026-12-16-pesticide-sprays-row-design.md` (the row) points here. No
sjvair.com or `@sjvair/sdk` change is needed (below).

## Intent

monitor-map's Layers menu gets a "Pesticide Sprays" row. Turned on, the map shows the SprayDays
notices of intent that are open or coming up: a grower's notice that they plan to apply a
California-restricted pesticide in a square-mile section. Parents and neighbours use it to see
whether spraying is planned near them. It's a general map feature, so it's a map-sdk preset that
other hosts can use: the dashboard's Map widget draws the same notices with its own code today
(`data-dashboard` `src/lib/widgets/map/data/notices.ts`) and could move to this preset; that's
its own decision. The row came from the menu demo (label only); the rest came from the
conversation with the user.

## The user's decisions (2026-12-16)

- The row is "Pesticide Sprays", under Layers, with Lucide's **Paint Gun** icon. monitor-map's
  Layers order becomes Fire & Smoke, Pesticide Sprays, Weather Stations, EV Chargers.
- **Which notices:** every notice open or coming up, in one view, no day picker. That is
  `notices/active/` with no date.
- **Markers:** a pink rounded-square badge with the paint gun glyph, and a count chip when a
  section holds more than one notice (option B of the mockups). Not the dashboard's numbered
  circle, which reads as a monitor on this map.
- **Card and legend** as mocked up (below), each notice tagged "Window open" or "Upcoming".
- **Refresh:** fetch on turn-on, then re-check every **6 hours**, not hourly: the server imports
  SprayDays once a day (14:00 UTC). The tags and expiry update in the browser from the notices'
  own times, with no request.
- **Where:** a map-sdk preset with its own store (approach 1 below).
- **Crowded sections** (after the builder check): the card shows up to **5** notice rows, then
  one summary line for the rest ("+ 8 more, Dec 13–17: 6 field fumigation, 2 ground ·
  1,3-Dichloropropene ⚠, Chloropicrin ⚠"). The busiest section held 13 notices on 2026-12-16,
  locally and in production.
- **Card foot** (after seeing it live, 2026-12-16): the card no longer shows the explainer; its
  foot is only "Source: {scale.source name}". The explainer stays in the legend.
- **Legend** (after seeing it live, 2026-12-16): option (b): the section keeps its title (the
  layer label) and its one symbol row is the badge with "Numbered: how many notices" in place of
  the level's label; no separate units line. The explainer note stays at the section's foot.

## Goals, non-goals, anti-goals

- **Goals:** a person sees where restricted-pesticide applications are planned or may still
  start, when, how (method), how much, and with what (products, chemicals of concern), with the
  server's explainer that a notice is a plan, not proof.
- **Non-goals:** past or archived notices; a day picker; filters (chemical, method, narrow);
  section outlines; a card or side panel (monitor-map has `MapView`'s `card` off); alerts or
  sign-up flows; the dashboard adopting the preset.
- **Anti-goals:** any change for a host that doesn't use the preset (beyond new message keys in
  its message type); any change to the sjvair.com Pesticides or Facility Emissions explorers;
  hardcoded labels, colours or explainer text; presenting a notice as a field location or as
  proof that spraying happened.

## Approaches considered

1. **A map-sdk preset with its own store (chosen).** `createSprayNoticesStore` in `./stores`,
   `sprayNoticesPlugin`, `SprayNoticeTooltip`, `sprayNoticesOptions`. Hosts add the row and
   the plugin. map-sdk ships it in a minor release. General and reusable.
2. **The preset without a store,** the host fetching and passing a `DataSource` (as schools do).
   Less map-sdk code, but every host would write its own fetch, refresh and error handling; only
   the dashboard already has one.
3. **monitor-map's own plugin** on `pointsPlugin`. One release, but against the rule that
   general map features belong in map-sdk; nobody else could reuse it. Ruled out.

**Refresh** (the user chose a): (a) re-check every 6 hours, no server change; (b) the server says
when it last imported and the client re-fetches after it (exact, but a server change);
hardcoding 14:00 UTC in the client was ruled out (breaks silently if the schedule moves).

## What the server gives (sjvair.com `fd517f6b`, unchanged)

- `GET /api/2.0/pesticides/notices/active/` with no `date`: every notice scheduled from 4 days
  ago on, soonest first (`ActiveNoticeList`, `camp/api/v2/pesticides/sections.py`). A bare
  GeoJSON `FeatureCollection` `{ type, as_of, features }`. Each feature is a **Point at the
  centre of its MTRS section** (not the field), `id` its sqid, properties `id`,
  `scheduled_application`, `scheduled_end` (+4 days), `county` (name), `application_method`
  (SprayDays' wording), `aerial_ground` (`G|A|F|O|none`), `treated_amount`, `treated_units`,
  `section` (MTRS id), `section_id` (sqid), `products[{id,name}]`,
  `chemicals[{id,name,display_name,is_of_concern}]`. No `past` without a date. Hard cap: over
  2,000 matches is a 400 "bbox too large". Server cache 5 minutes, keyed on a version every
  import bumps.
- A notice is one scheduled moment; the grower may start any time up to 4 days after
  (`NOTICE_GRACE_DAYS`). SprayDays posts 24–48 h ahead, so the list reaches about two days out.
- `fetch_pesticide_notices` imports once a day at 14:00 UTC (6 or 7 am Pacific).
- `GET /api/2.0/pesticides/meta/` (`Cache-Control: max-age=86400`): `scales["spray-notice"]`
  (category, one level `{ key: "notice", label: "Spray notice", color: "#e64980" }`, label
  "Spray Notices", `source` `{ name: "California Department of Pesticide Regulation, SprayDays",
  url }`), `methods` (`G` Ground, `A` Air, `F` Field fumigation, `O` Other, `none` Not
  reported), `notes.noi_meaning` (`title`, `summary`, `detail`, `source_url`).
- The catalog's `pesticide-notices` dataset (`meta/datasets/`), source "SprayDays (California
  DPR)".
- `@sjvair/sdk` 5.0.0+ wraps both: `getActivePesticideNotices(params?)` and
  `getPesticidesMeta()`. map-sdk's pin (`5.1.0`) has them.

**Production checked 2026-12-16** (read-only GETs): `notices/active/` answers (257 notices in
135 sections, the busiest 13), `pesticides/meta/` has the `spray-notice` scale, `methods` and
`noi_meaning`, and the catalog has `pesticide-notices`. So hosts' releases wait on no server
deploy. Note `pesticides/meta/` wraps its body in `data` (the SDK unwraps it).

**Method labels:** the SDK documents `methods` as the use records' methods, but the server maps
each notice's SprayDays wording onto the same codes on purpose (`notice_method_code`,
`stats.py`), and the dashboard shows these labels for notices. So the card uses them, with
`application_method` as the fallback (my call, builder check).

Local data on 2026-12-16: 151 notices in 66 sections; the busiest section held 13; every notice
had a point and a section; 142 had one chemical, 9 had two.

## Data flow

```
sjvair.com                      @sjvair/sdk                         map-sdk
pesticides/notices/active/ ──>  getActivePesticideNotices() ──>  createSprayNoticesStore
                                                                    (on init, every 6 h,
                                                                     tags/expiry by timer)
pesticides/meta/           ──>  getPesticidesMeta()        ──>  store (methods, note) and the
                                                                default MetadataProvider (scale)
meta/datasets/             ──>  getDatasetCatalog()        ──>  provider attribution
```

### `createSprayNoticesStore(options?)` (`src/lib/stores/spray-notices-store.svelte.ts`)

Exported from `./stores`, so it stays off the map engine (`test:bundle`).

- **API**, the weather stations store's names: `init({ signal })`, `pauseAutoUpdate()`,
  `resumeAutoUpdate()`, `initialized`, `status: DataStatus`, `dataSource`, plus `meta` (the
  method labels and the explainer, or null) and `dispose()` if the other stores have it.
  Options: `refreshIntervalMs` (default 6 h). Abort rules as in `abort.ts` (a superseded call
  resolves quietly; a caller's aborted signal rejects).
- **Fetching:** `getActivePesticideNotices()` with no params, and `getPesticidesMeta()` once.
  Every `refreshIntervalMs` while auto-update runs. Background tabs throttle timers, so on
  `visibilitychange` to visible the store re-fetches if the interval has passed.
- **Grouping:** one map feature per `section_id`, at the notices' shared point; a notice with
  no `section_id` gets its own feature (`notice:<id>`). Notices in a group are sorted by
  `scheduled_application`. A notice with no geometry is dropped (deferred, below). Groups are
  sorted by section id so markers are deterministic.
- **Feature properties** (`SprayNoticeGroupProperties`): `refKey`, `name` (for the list and
  accessible names: "{section}, {county}" through message keys, with variants for a missing
  section or county), `value` (constant, so every badge takes the scale's one level), `count`,
  `notices[]` (the server's properties, each with a computed `state: "upcoming" | "open"`).
- **Time, in the browser:** a notice is `"upcoming"` before `scheduled_application`, `"open"`
  until `scheduled_end`, then removed. The store sets one timer for the next of those moments
  across all notices (re-armed after each, and on `visibilitychange`), so tags flip and notices
  drop on time with no request and no per-minute rebuild. A group left empty disappears.
- **Status:** a failed load (network, non-2xx, including the 2,000-cap 400) is `unavailable`,
  reason `spray-notices`; the store keeps its schedule, so it recovers on the next check. A
  loaded store that fails a refresh keeps its notices (and keeps expiring them by time). Zero
  notices is `ready` with an empty collection, not unavailable.
- Presets never fetch: the host creates the store and calls `init` on the first turn-on.

### Metadata

The default `MetadataProvider` adds `"pesticide-notices"` to `SCALE_DATASETS`, read from a
memoized `getPesticidesMeta()`, so `{ dataset: "pesticide-notices", entryType: "spray-notice" }`
resolves to the server's scale (colour, level label, scale label). `attribution` already reads
the catalog's source. The store reads `methods` and `notes.noi_meaning` from its own
`getPesticidesMeta()` call; that is a second request for the same cached meta, the same
trade-off as the weather store's (recorded in `DEFERRED.md`, "Weather metadata is fetched twice").
The scale ref is one exported constant (`SPRAY_NOTICES_SCALE`), as map-sdk matches scales by
identity.

## Markers (`sprayNoticesPlugin`, `src/lib/presets/spray-notices.svelte.ts`)

Built on `pointsPlugin`:

- **Badge:** a rounded square in the scale's level colour, a white outline, and Lucide's
  `paint-gun` glyph in white (path data copied with its ISC notice, as `school-icons.ts` does
  for `school` and `baby`). Drawn as an `icon` image. No scale or a missing level: the neutral
  fill pointsPlugin uses for no level.
- **Count chip:** when `count > 1`, a small white pill with the number in black at the badge's
  top-right. This is a **new opt-in, general `pointsPlugin` option** (badge-style markers can't
  use `count`, which numbers circles); its exact shape (an extension of `label` with a chip
  background, or its own option) is the builder's call. The chip carries the number in text, so
  colour carries nothing alone.
- **Clusters** while the host passes `cluster` (monitor-map: the toolbar's Clusters setting),
  with the monitors' radius and max zoom. A cluster bubble sums the notices (`count`), not the
  sections, and its tooltip says "{n} spray notices in {m} sections" (message keys, plural
  forms).
- `selectable: false`; `tooltipShowsName: true`; `tooltipOnTouch: true` (a tap shows the card on
  a phone; there is no panel or popup); `marksPlaces: false` (a notice marks an area, not a
  place); listed in the feature list, one row per section, the count in the accessible name
  ("3 spray notices, MDM-T29S-R25E-08, Kern County").
- Plugin id `spray-notices`. Hosts set its draw order (monitor-map: below monitors).

## The card (`SprayNoticeTooltip.svelte`)

Shown on hover and on a tap, following the pointer; it can't scroll or take focus. Everything
from the server or the `format` provider, every string a `mapsdk_*` key.

- **Header:** a swatch and "Spray notice" (the level label) or "{n} spray notices"; the county
  as the title; "Section {section} (the square mile, not the field)", with variants when either
  is missing.
- **One notice:** a "Window open" or "Upcoming" tag; Scheduled {date-time}; May begin through
  {scheduled_end}; Method {methods label for `aerial_ground`, else `application_method`};
  Treated {amount} {units}; Products; Chemicals, each of concern marked with a warning glyph
  and the words "of concern" (an empty list reads "None listed").
- **Several notices:** one compact row each: date-time and tag; method and amount; chemicals
  (concern marked). Products are left out to keep rows short. At most **5** rows (the user's
  decision), the first five in scheduled order (my call: the server's and the dashboard's order).
  Past five, one summary line for the rest: "+ {n} more, {first day}–{last day}: {count}
  {method} …" (method counts largest first, labels from the meta) "· {chemicals}" (every
  distinct chemical among them, concern marked). The card stays phone-sized; nothing is
  scrollable.
- **Foot:** "Source: {scale.source name}" only; the explainer is in the legend (decided
  2026-12-16, after seeing it live; an earlier build showed the whole explainer here).
- Dates and times in Pacific through `format`. The compact rows and the summary use a shorter
  form ("Mon Dec 14, 7:30 am", "Dec 13"): a new **optional** `FormatProvider` method with a
  default, so a host's own provider still type-checks (builder check). Tags are words; the warning glyph has the words
  beside it or an accessible name.

## Legend

One section titled by the layer label ("Pesticide Sprays"), a `symbols` row with the badge and
the text "Numbered: how many notices" (not the level label; no units line). Note slot: the
explainer's `summary`; (the `symbols` legend has no units line or note today: an additive change
to its legend data, found in the builder check;) "No spray notices right now" when ready and empty; "Spray notices
couldn't be loaded." when unavailable (kept on an unavailable status, as `hostLegend` does).

## Toolbar row (`sprayNoticesOptions`, `src/lib/options/`)

```ts
sprayNoticesOptions(map: MapContext, { key?: "sprayNotices", icons?: { row?: OptionIcon } })
  => { row: OptionCheckbox; defaults: OptionValues }   // defaults: { sprayNotices: false }
```

A plain checkbox, label "Pesticide Sprays" (`mapsdk_spray_notices_row`), read through
`map.messages` so a host's own message provider applies, and no help text: `OptionCheckbox` has
no help affordance, and adding one would change the shared toolbar; the explainer is in the legend
and the card (decided while building, 2026-12-16). The host supplies the icon (monitor-map: Lucide
`PaintGun`).

## Constraints

- Theme tokens only, apart from the scale's colour, the badge's white outline and glyph, and the
  chip's white and black (fixed, like the school badges; recorded in `CLAUDE.md`'s exceptions).
- No hardcoded labels, colours or explainer text; every UI string a message key; README "Changes"
  lists the new keys; README examples and `readme-examples.test.ts` cover the new exports.
- Bundled licences: Lucide's path data is ISC.
- `./stores` and `./data` stay off maplibre and MapTiler (`npm run test:bundle`).
- No change to any existing plugin's output: the new `pointsPlugin` option is opt-in.

## Tests

- **unit/client:** grouping, sorting, constant value, name variants; state by time and the
  single next-transition timer (fake timers): upcoming→open, open→removed, empty group removed;
  6-hour refresh, visibility re-check, superseded and aborted calls; failure → unavailable, a
  failed refresh keeps notices; provider resolves the pesticide scale; options row and defaults.
- **browser:** the tooltip's one- and several-notice forms, tags, concern marking, missing
  section/county; the legend's empty and unavailable notes; the count chip option on
  `pointsPlugin`.
- **e2e:** the demo gets the layer with fixture notices; a hover shows the card.

## Release

map-sdk **1.4.0** in the branch that carries the work, README "Changes" listing the new keys and
exports; hosts pin it to use the preset. The release needs the user's yes.

## Deferred (recorded in `DEFERRED.md` in the change)

- Notices without geometry are dropped without a note. Revisit if the server sends them.
- The 2,000-match cap: a valley-wide request is unavailable past it. Revisit on a 400 in
  production or after the first spring season (production's busiest 5 days so far: 224).
- Pesticides meta fetched twice (store and provider). Revisit with a shared metadata cache.
- Refresh follows a fixed 6-hour interval, not the server's import time. Revisit if users want
  new notices the same morning; it needs the server to say when it last imported.
- The dashboard's own notice layer could use this preset (map-sdk's side: noted in the README).
- The count chip sits under the "ring" selection's check badge (spray notices aren't selectable).
- A chip can draw over an overlapping badge (chips are one layer above all icons).

## Left to the builder

The count chip's API shape; exact message wording within the mockup; the cluster bubble's look
(pink, white count, like the schools' bubbles); file layout within `presets/` and `stores/`.
