# Weather Stations layer

_2026-12-14._ The main design of the "Weather Stations" map layer, across four repos. Short specs
point here: sjvair.com `docs/superpowers/specs/2026-12-14-weather-stations-api-design.md` (the API
and the scales), sdk-js `docs/superpowers/specs/2026-12-14-weather-stations-design.md` (5.1.0)
and monitor-map `docs/superpowers/specs/2026-12-14-weather-stations-row-design.md` (the row).

## Intent

monitor-map's Layers menu gets a "Weather Stations" row beside EV Chargers. Under it are five
readings: Temperature, Humidity, Dew Point, Wind and Precipitation. Picking one shows that reading
on every CIMIS weather station SJVAir imports. It's a general map feature, so it's a map-sdk preset
that other hosts (the dashboard's Map widget) can use later. The source of the row list was an old
menu demo with labels only; the rest of the design came out of the conversation with the user.

## The user's decisions (2026-12-14)

- One reading at a time; picking one shows it on every station.
- No Atmospheric Pressure (CIMIS doesn't measure it).
- Lucide icons for now (`@lucide/svelte`, monitor-map's dependency).
- The weather scales come from the server, from a new `monitors/weather/meta/`, not from
  `monitors/meta/` (which would change the dashboard's charts and the web widget).
- The readings come from an opt-in `?dataset=weather` on `current/<entry_type>/`.
- The layer is a map-sdk preset (store, plugin, toolbar row), not monitor-map's own plugin.
- Precipitation shows today's total since midnight, Pacific.
- The menu, markers, tooltip, legend and inactive look below, as proposed.
- **No card** (decided 2026-12-14, after the builder check found `MapView`'s card is map-wide and
  monitor-map has it off): a station shows its tooltip on hover, and on a tap on touch screens.
- The scales as proposed, plus: a 110 °F "Extreme heat" band; Beaufort's own steps up to 25 mph;
  a note that stations measure over irrigated grass.
- map-sdk ships as **1.1.0**, its new message keys listed in the README's "Changes".

## Goals, non-goals, anti-goals

- **Goals:** a person sees the chosen reading at every station, coloured by a server scale, with
  a legend and tooltip that say what and when; wind shows its direction.
- **Non-goals:** a station side panel or chart (deferred, below); Atmospheric Pressure; soil
  temperature, radiation, ETo and the other CIMIS readings; history or `at/` for weather; the
  dashboard adopting the layer (its own decision).
- **Anti-goals:** any change for a host that doesn't use the preset (apart from the new message
  keys in its message type); any change to the air-quality map's data, the dashboard or mobile;
  hardcoded labels, units, scales or colours in a client.

## Approaches considered

- **Where the scales live.** In `monitors/meta/` (one place for every scale, but the dashboard's
  weather charts would gain colour bands and the web widget would show temperature) or **a new
  `monitors/weather/meta/`** (no client changes; the dashboard can opt in later). The user chose
  the new endpoint, under `monitors/` beside `monitors/weather/place/`.
- **Where the readings come from.** **`current/?dataset=weather`** (opt-in, the default response
  unchanged); `DefaultCalibration` rows for CIMIS (not enough alone, as `current/` drops opt-in
  types, and against "only PM2.5 and O3 on the map"); or hourly bulk summaries (no wind direction,
  later than raw). The user took the first.
- **Who owns the layer.** **A map-sdk preset** (general; reusable) or monitor-map's own plugin
  like EV Chargers (smaller map-sdk change, but marker rotation and on-marker text are map-sdk
  work either way). The user chose the preset.
- **Precipitation.** **Today since midnight** (exists on the server: bulk open-day summaries),
  the last 24 hours (needs a new rolling figure), or the last hour (mostly zeros). The user chose
  today.

## Units

The server stores what CIMIS sends in English units (`unitOfMeasure: 'E'`): temperature and dew
point °F, humidity %, wind speed mph, wind direction degrees (the direction the wind comes
**from**), precipitation inches. The map shows the same units, read from each scale's `units`.

## Data flow

```
sjvair.com                         @sjvair/sdk 5.1.0                 map-sdk
current/<t>/?dataset=weather  ──>  getMonitors(t, {dataset})    ──>  createWeatherStationsStore
monitors/precipitation/summaries/  getMonitorSummariesBulk-          (polls, one reading at a time)
  daily/open/?type=cimis      ──>    DailyOpen({type})          ──>      │ dataSource
monitors/weather/meta/        ──>  getWeatherMeta()             ──>  default MetadataProvider
meta/datasets/ (weather       ──>  getDatasetCatalog()          ──>    (scales, labels, precision,
  monitor_types, labels)                                                monitor types)
```

### `createWeatherStationsStore(options?)` (`src/lib/stores/weather-stations-store.svelte.ts`)

Exported from `./stores`, so it stays off the map engine (`test:bundle`).

- **Readings:** `type WeatherReading = "temperature" | "humidity" | "dewpoint" | "wind" |
  "precipitation"` (exported, with `WEATHER_READINGS` in menu order). Each maps to its entry types
  and its scale: wind is `windspeed` (scale, value) plus `winddirection` (angle); the others use
  their own entry type.
- **API:** `reading` (`$state`), `setReading(r)`, `init({ signal })`, `pauseAutoUpdate()`,
  `resumeAutoUpdate()` (the monitors store's names), `initialized`, `status: DataStatus`, `dataSource`. Polling every 10 min by
  default (`pollIntervalMs`), as CIMIS readings are hourly and land 1–3 h late. A reading change
  fetches at once and cancels the request it replaces (a superseded call resolves quietly; a
  caller's aborted signal rejects, as in the monitors store, with `abort.ts`).
- **Fetching per reading:**
  - temperature, humidity, dew point: `getMonitors(t, { dataset: "weather" })`.
  - wind: `windspeed` and `winddirection` in parallel, joined by station id. A station with speed
    but no recent direction shows the speed as a circle (no arrow).
  - precipitation: `getMonitors("precipitation", { dataset: "weather" })` for the stations,
    their activity and last reading time, plus `getMonitorSummariesBulkDailyOpen({ entryType:
    "precipitation", type: <weather monitor types> })` for today's total (`sum` of the row whose
    date is today, Pacific). A station with no row for today shows `0.00` if it's active and has
    reported today, else no value.
  - The weather monitor types come from the catalog's weather `monitor_types`, never a hardcoded
    `"cimis"`.
- **Features** (`WeatherStationProperties`): `id`, `name`, `device`, `value: number | null`,
  `direction: number | null` (wind only, degrees from), `timestamp` (the reading's, or the last
  hourly reading's for precipitation), `isActive` (the server's `is_active` for that entry type),
  `reading`. The `dataSource.scale` is a `ScaleRef` `{ dataset: "weather", entryType }` (wind:
  `windspeed`).
- Presets never fetch: the host creates the store, as with the monitors store, and calls `init`
  when the row is turned on.

### Metadata

The default `MetadataProvider` (`src/lib/data/metadata.ts`) adds `"weather"` to
`SCALE_DATASETS`, read from a memoized `getWeatherMeta()`. A `scale` for `{ dataset: "weather" }`
resolves from its `scales`; `entryType()` labels and units come from the scale; precision from
the catalog's `display.precision` (existing). The siting note (`notes.siting`, with
`applies_to`) is read through a new optional provider method `datasetNote(dataset, entryType)`
(optional, so a host's own provider still type-checks).

## Markers (`weatherStationsPlugin`, `src/lib/presets/weather-stations.ts`)

Built on `pointsPlugin`, with two new **opt-in** `pointsPlugin` options that other hosts may use:

- **`label: { property, format? }`**: text drawn on each marker, from a feature property,
  formatted by `format(value, env)` (default: the value at the entry's precision). A symbol layer
  above the icons, `text-allow-overlap`, the basemap's fonts (`["Roboto Bold", "Noto Sans
  Bold"]`), black or white by the level colour through `readableTextExpression`. It works with
  `icon` (unlike `count`, which stays circles-only).
- **`rotate: { property, offset? }`**: `icon-rotate` from a feature property, with
  `icon-rotation-alignment: "map"`, so an arrow keeps its compass bearing as the map turns. A
  feature without the property isn't rotated.

The preset:

- **Round markers** for temperature, humidity, dew point and precipitation, drawn as SVG `icon`s
  (the `circle` option has no muted state; `icon.muted` does), filled with the level colour, the value as text inside: whole numbers on the marker (`72°`, `45%`, `51°`),
  precipitation at the catalog's precision (`0.15″`). The tooltip uses the catalog precision for
  all. (Whole numbers on the marker are the builder's call, for size.)
- **Wind:** an arrow marker pointing the way the wind blows (`rotate` with `direction + 180`),
  coloured by speed, the mph as a label beside it (offset so it doesn't spin with the arrow).
  Calm (the scale's `calm` level, under 1 mph) or no direction: a circle with the speed.
- **Inactive** (`isActive` false): `icon.muted`, `#969696` (the user's fixed colour for inactive
  monitors, extended to stations; recorded in `CLAUDE.md`'s exceptions), no label.
- **No clustering.** There are a few dozen stations.
- `selectable: false`; `tooltipShowsName`; `marksPlaces` (stations mark places, like monitors);
  `tooltipOnTouch: true`, so a tap shows the tooltip on a phone (monitors and EV set it false,
  because a tap there opens a panel or popup; a station has neither).
- Plugin id `weather-stations`. Hosts set its draw order (monitor-map: above monitors, below EV).

## When the server lacks the endpoints, or a request fails

Today's server ignores `?dataset=`, so `current/temperature/?dataset=weather` returns the air
monitors that report temperature (PurpleAir does). The store must never show those as stations:

- **Only the weather dataset's monitor types are kept.** The store drops any feature whose monitor
  type isn't in the catalog's weather `monitor_types` (`cimis`). Against an old server that leaves
  nothing.
- **A failed or empty load draws nothing and says so.** On a network error, a non-2xx response or
  `getWeatherMeta()` failing, the layer draws no markers, the legend shows "Weather station data
  isn't available right now" (message key `mapsdk_weather_unavailable`), and the row stays in the
  menu. The store keeps polling, so the layer fills in once the server has the endpoints. Nothing
  throws to the host; the error goes where the monitors store's errors go.
- **The scales missing alone** (`"unavailable"` from the provider) is handled the same way: there
  are no colours to draw with, so it counts as unavailable.

## Tooltip

`WeatherStationTooltip.svelte`, built on `MonitorReadingBox` (its header, value box in the level
colour, `figure` and `subheading` lines). It has everything a card would: there is no station card,
because `MapView`'s `card` is one setting for the whole map, and turning it on would give every
layer a card.

- Header: the station name. Subheading: the `device` from the server ("CIMIS Weather Station").
- Value: the reading with units and the level label (`72.4 °F · Mild`).
- Figure line: "as of {time}" through the `format` provider (Pacific); precipitation:
  "Today since midnight · as of {time}"; wind: "{speed} mph from the {direction}" (eight compass
  points, one message key each, so no sentence is assembled from words).
- Inactive: "No recent reading", then "Last reading {time}".

`MonitorReadingBox` is shared by four tooltips: any change to it must leave the others unchanged
(`docs/working-notes.md`).

## Legend

One section for the chosen reading: the scale's bands as **blocks** (`legendDisplay: "blocks"`),
title the scale's label, units line from the scale. Notes:

- Wind: "Arrows point the way the wind is blowing." (message key).
- Temperature, humidity, dew point: the server's siting note.

Wind has eight bands: check the block labels wrap acceptably at phone width.

## Toolbar row (`weatherStationsOptions`, `src/lib/options/presets.ts`)

```ts
weatherStationsOptions(map, { key?: "weatherStations", readingKey?: "weatherStations:reading",
  icons?: { row?: OptionIcon } & Partial<Record<WeatherReading, OptionIcon>> })
  => { row: OptionCheckbox; defaults: OptionValues }
```

- A checkbox row ("Weather Stations", message key) with one `radio` child for `readingKey`, five
  choices in `WEATHER_READINGS` order. Choice labels come from the metadata (scale labels; wind
  reads "Wind", a message key, as its scale is "Wind Speed"); until the metadata loads, message
  key fallbacks.
- Defaults: `{ weatherStations: false, "weatherStations:reading": "temperature" }`.
- A checkbox with a radio child is allowed by the types but used by no preset yet: check the
  narrow panel and the wide dropdown draw it (indent, guide line) and that `values.ts`'s
  select-all and reset handle a radio child.

## New message keys

`mapsdk_options_weather_stations`, `mapsdk_weather_reading_temperature`, `_humidity`,
`_dewpoint`, `_wind`, `_precipitation` (fallback labels), `mapsdk_weather_as_of`,
`mapsdk_weather_today_since_midnight`, `mapsdk_weather_no_recent_reading`,
`mapsdk_weather_last_reading`, `mapsdk_weather_unavailable`, `mapsdk_weather_wind_from_n`, `_ne`, `_e`, `_se`, `_s`, `_sw`,
`_w`, `_nw`, `mapsdk_weather_legend_wind_note`. The builder may adjust the list; the README's
"Changes" for 1.1.0 lists the final keys.

**Hosts with a full message table** (the dashboard's `MAP_MESSAGES: Record<MessageKey, Message>`
and its test that covers every key) fail their type check and that test on upgrading until they
add these keys. Nothing breaks at runtime, and pinned hosts see nothing. The user chose 1.1.0
with this stated in "Changes": "A host that supplies a full message table must add these keys."

## SDK requirement

The default `MetadataProvider` imports `getWeatherMeta()`, new in `@sjvair/sdk` 5.1.0, so 1.1.0's
SDK peer range is `^5.1.0` (dev pin 5.1.0). "Changes" says so: "Requires `@sjvair/sdk` 5.1.0 or
later." 5.1.0 is additive, so a host on 5.0 upgrades without code changes.

## Tests

- `pointsPlugin` `label` and `rotate`: paint/layout expressions without a GL map
  (`createExpression`), a feature without the property, `label` with `icon`; hosts that set
  neither get the same layers as before.
- Store (client project, fake timers): each reading's fetches; wind join; precipitation's today
  row; a reading change cancels the old request; polling; pause/resume; aborted caller rejects.
- Old server: a `current/` response of PurpleAir rows gives no features; a 404 from
  `monitors/weather/meta/` and a network error each give the unavailable state, no markers, and
  a later successful poll recovers.
- Metadata: `weather` scales resolve; pending and `"unavailable"` too
  (`docs/working-notes.md`); a host provider without `datasetNote` still works.
- Preset: inactive muted, calm circle, arrow rotation, legend note, tooltip text per reading.
- Options: the row and its radio child, defaults, reset, narrow and wide (browser project, park
  the pointer).
- e2e: a fixture per new endpoint (`e2e/fixtures/`); the demo gains the row.
- `npm run test:bundle` (the store under `./stores` stays engine-free), `test:licenses`, README
  examples test.

## Deferred (recorded in the repo that would do the work, in the same change)

- monitor-map: a station side panel with every reading and a chart. Why: a bigger piece; the
  tooltip covers the first version. Revisit: when users ask for station history, or the dashboard
  adopts the layer.
- map-sdk: the other CIMIS readings (soil temperature, radiation, ETo). Why: not asked for.
  Revisit: on request.

## Order of work and releases

Build and test all four locally first: the sjvair.com branch in a throwaway container against the
dev data; an unreleased SDK in map-sdk and monitor-map (per each repo's working notes); an
unreleased map-sdk in monitor-map through `npm run map-sdk:pack` (never committed). Then the
user's asks, grouped:

1. **sjvair.com:** merge the PR into `main` (deploys; no production command).
2. **sdk-js:** merge the feature PR into `release/5.1.0`, merge that into `main`, push tag
   `v5.1.0` (publishes), GitHub release.
3. **map-sdk:** push the branch, merge the PR, release 1.1.0 (SDK dev pin 5.1.0, peer range
   `^5.1.0`).
4. **monitor-map:** merge the PR (reaches production through sjvair.com's unpinned build), release
   5.1.0 (pins map-sdk 1.1.0 and SDK 5.1.0).

## Calls made by the designer (check these)

- No station card; tooltip on hover and on tap (`tooltipOnTouch: true`). Approved by the user,
  2026-12-14, after the builder check.
- SDK peer range `^5.1.0`, stated in "Changes", rather than feature-detecting `getWeatherMeta`.
- Round markers are SVG `icon`s, because only `icon` has a muted state for inactive stations.
- The store's pause method is `pauseAutoUpdate()`, as on the monitors store.
- Whole numbers on round markers; the tooltip uses the catalog's precision.
- Against a server without the endpoints, the layer keeps only `cimis` features and otherwise shows
  an "unavailable" legend line, so it never shows air monitors as stations.
