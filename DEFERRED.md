# Deferred work

map-sdk's register of work that was deferred on purpose. Add an entry in the same change that defers
something. Each entry has a date, why it was deferred, and what should trigger revisiting it.
Entries leave only by being done, or dropped by the user (moved to "Dropped", with the reason).
Search this file for due triggers before starting work.

Entries up to 2026-11-25 were kept in data-dashboard's `DEFERRED.md` and moved here on 2026-12-14.

## Layers and data

- **No e2e covers fire's zoom-10 switch or the Live map's click easing.** _Deferred 2026-11-04 (#4
  reviews); re-dated 2026-12-15 by the user._ HMS fire draws groups below zoom 10 and hotspots from
  it, and a click on the Live map eases the camera to the feature. Client tests cover the layers'
  zoom ranges; nothing drives either in a real map. Why: both work, and an e2e for them is slow to
  write against the stub style. **Revisit when** someone next changes fire's zoom ranges or the
  click easing.

- **Readings are cut to whole numbers on every map.** _Deferred 2026-11-04 (#4 reviews); re-dated
  2026-12-15 by the user._ The monitor and collocation tooltips cut readings to whole numbers, as
  sjvair.com's map does, so a ppm-scale entry type such as CO would read "4" in Moderate's color.
  Why: every entry type hosts show today reads in whole units. **Revisit when** a host shows a
  ppm-scale entry type.

- **Western Kern's methane plumes overlap at the opening zoom.** _Deferred 2026-12-24 (methane
  plumes)._ At zoom 7 the oil field sources sit closer together than 24 px, so they read as one clump;
  they separate by about zoom 9. Why: each keeps its true place, and gathering them into bubbles would
  hide the plumes. **Revisit if** people can't pick out the sources, or the source count grows.

- **Three stores repeat the same refresh code.** _Deferred 2026-12-24 (methane plumes)._ The weather
  stations, spray notices and methane plumes stores each hold their own copy of the shared init run,
  the refresh timer, pausing, and the refetch on returning to the tab (the last two, also the meta
  retry). Why: sharing it would rework two shipped stores in a release that is about neither. 1.7.0
  (2026-12-28) gave the spray and methane copies the same retry and time limit. **Revisit when** a
  fourth refreshing store is added, or one of those rules changes.

- **The spoken summary counts an empty layer with no scale while it loads.** _Deferred 2026-12-28
  (the user; found in 1.7.0's review)._ `ViewSummary` learns that a layer is loading or failed from its legend, and a layer
  with no scale has none, so it can say "0 Monitors" during a reload (on the first load too for shapes
  with no level colors). Why: every layer map-sdk's own stores feed has a scale or a status line, and
  monitor-map's layers without one load only once. **Revisit when** a host has a layer with no scale
  that reloads, or `MapPlugin` gains a status of its own.

- **Two tile reloads can still overlap and leave markers ignoring the pointer.** _Deferred 2026-12-29
  (the user; found in 1.7.0's review, by reading)._ MapLibre 5.24 loses a tile's raw data when two
  reloads come while it is parsed (`docs/working-notes.md`). `pointsPlugin` puts images on the map before
  their markers, which leaves two ways: several images arriving one by one after the 5 s limit, or the
  selection changing twice within one parse on an `enlarge` layer. The next data load clears it. Why:
  neither has been seen, and the fault is MapLibre's. **Revisit when** "Out of bounds. Index requested"
  shows up again, or `@maptiler/sdk` moves to a newer MapLibre.

- **The weather stations store waits without a time limit.** _Deferred 2026-12-27 (1.6.1, the user);
  narrowed 2026-12-28 (1.7.0), when the other stores got one._ A weather request that gets no answer
  leaves the layer reading "Loading": for good on the first load, since polling starts after it, else
  until the next poll replaces the request. Why: a stuck layer leaves the map
  usable, and its polling and reading changes have their own rules for what a failure blanks.
  **Revisit when** the layer is reported stuck on "Loading", or that refresh code is next changed.

- **Other CIMIS readings** (soil temperature, radiation, ETo). _Deferred 2026-12-14._ Why: not
  asked for. **Revisit** on request.

- **Weather metadata is fetched twice per load.** _Deferred 2026-12-14 (weather stations final
  review)._ The weather stations store and the default metadata provider each fetch
  `monitors/weather/meta/` and `meta/datasets/` on their own, so a load makes two requests to
  each. (Since 1.7.0 a scale that couldn't be fetched is asked for again, so a legend no longer
  stays "unavailable".) Why: rare, since both hit the same endpoint at the same moment. **Revisit**
  when a shared metadata cache lands.

- **The weather reading names aren't asked for again after a failure.** _Deferred 2026-12-28
  (1.7.0, the user)._ `weatherStationsOptions` asks for each reading's label once per map; when the metadata
  fails, the choices keep map-sdk's own names for the readings. Why: those names are already right.
  **Revisit if** the server's labels come to differ from them.

- **A `label.font` option for `pointsPlugin`.** _Deferred 2026-12-14 (weather stations final
  review)._ Marker labels use the MapTiler basemaps' `["Roboto Bold", "Noto Sans Bold"]`, so a host
  on a non-MapTiler basemap whose glyphs lack those fonts gets no label text. Why: every host uses
  MapTiler's basemaps today. **Revisit when** a host uses another basemap.

- **Monitor readings round in the list but are cut off in the tooltip.** _Deferred 2026-11-08 (#15;
  the user chose to fix fire only)._ The monitor tooltip cuts its reading to a whole number, as
  sjvair.com's map does, while the feature list and its accessible names round to the metadata's
  precision. Near a level boundary they disagree: a PM2.5 reading of 9.06 shows "9" in the box but
  "9.1 µg/m³, Good" in the list, and Moderate starts at 9.1. Fire values use one cut-off everywhere
  (`pointsPlugin`'s `truncateValues`). **Revisit when** monitor values or list formatting are next
  touched, or a user reports a number that disagrees with its level: turn on `truncateValues` for
  monitors (rows would then read "9.0").

- **A fire group pinned below zoom 10 stays pinned past it.** _Deferred 2026-11-11 (pinned card
  review)._ HMS fire draws groups below zoom 10 and hotspots from it. A group's card pinned before
  zooming in stays after its layer stops drawing, until the next click elsewhere or Esc. **Revisit
  when** the HMS fire preset is next changed.

- **"hms-fire icon could not be loaded" warning in the e2e tests.** _Found 2026-11-03 (milestone
  1)._ The demo's browser tests logged this MapLibre warning; fires still drew with their level
  icons. Milestone 2 (#4) couldn't reproduce it in the Chromium e2e, a probe spec, or the browser
  tests. The suspect is `pointsPlugin` adding icon images in `image.onload`, after its layers.
  **Revisit when** someone next works on the fire plugin, or sooner if fire icons go missing on a
  map.

- **No schools store (`createSchoolsStore`).** _Deferred 2026-11-12 (the user)._ The options toolbar
  spec's section 4 called for a store in `./stores` on `getPesticideLocations`, with a region mode
  and a follow-the-view mode. Why: the dashboard loads its own data and passes plain `DataSource`s,
  and no other host draws schools. The schools preset documents the feature properties a host
  supplies. **Revisit if** a host wants schools without its own data layer.

- **Schools' count bubbles, small gaps.** _Deferred 2026-11-12 (schools review)._ A type a newer
  server adds is drawn (with no filter) and counted in a bubble's number, but has no line in the
  bubble's tooltip. `drawnAt` keeps every focus point it was asked about until teardown, re-checking
  each when the map settles, and doesn't guard against a point layer missing from the style
  (unreachable today: teardown runs before every style change). Why: three known types, one focus
  point per map. **Revisit when** the server adds a location type, or a host moves the focus point
  often.

- **Raster plugin.** _Deferred 2026-11-03 (milestone 1 spec)._ The plugin interface and legends
  allow rasters, but nothing is built. **Revisit with** TEMPO on a map, or wind if it moves to an
  open raster source.

- **Wind from open data.** _Deferred 2026-11-04 (milestone 2 spec, the user)._ `@maptiler/weather`
  is proprietary, so map-sdk can't depend on it, and monitor-map keeps its own wind layer. A wind
  plugin on open data, e.g. NOAA GFS winds (public domain) processed by the server into textures and
  drawn with an open-source layer (`webgl-wind`, ISC), would give every host wind. It needs new
  server work and would look different. **Revisit if** the dashboard wants wind on a map, or
  monitor-map wants to drop `@maptiler/weather`.

- **One frame of tint at a tile edge when the lens recentres.** _Deferred 2026-11-17 (the user,
  `0.1.0-beta.21`)._ The lens hides its townships once the sections' source has loaded, but MapLibre
  swaps a GeoJSON source's tiles one at a time. When the view spans several tiles that finish in
  different frames, the sections in an early tile can draw one frame before the townships under them
  hide, and the townships show through as a tint, never clear. Seen in 1 of 3 small-grid runs and 0
  of 30 recentres on a dashboard-like grid. Why: rare, one frame, and only a tint; a fix needs
  per-tile hiding or double-buffered section sources. **Revisit when** someone notices it.

- **`regionsPlugin` doesn't pass `style`, `pickable`, `valueText`, `tooltip`, `hoverable` or
  `listed` through.** _Deferred 2026-12-15 (HPI spec)._ Why: the only host that needs them uses
  `shapesPlugin` directly for a non-pollutant layer. **Revisit when** a host draws pollutant
  regions and wants one of them.

- **Spray notices without a point are dropped silently.** _Deferred 2026-12-16 (spray notices
  layer)._ The store leaves out a notice whose feature has no geometry, with no note in the legend
  or the list. Why: the server places every notice at its section's centre; none came without one
  locally or in production. **Revisit if** the server starts sending notices without a point.

- **Past 2,000 notices the spray layer is unavailable.** _Deferred 2026-12-16 (spray notices
  layer)._ `notices/active/` answers a 400 ("bbox too large") over 2,000 matches, and the store
  asks valley-wide, so the layer reads "Spray notices couldn't be loaded." Why: production's
  busiest five days so far held 224. **Revisit on** a 400 from that endpoint in production, or
  after the first spring season.

- **The pesticides meta is fetched twice.** _Deferred 2026-12-16 (spray notices layer)._ The spray
  notices store fetches `pesticides/meta/` for the method labels and the explainer, and the
  default metadata provider fetches it again for the `spray-notice` scale, as the weather
  metadata above. Why: the response is cached a day (`max-age=86400`) and both requests go out
  together. **Revisit when** a shared metadata cache lands.

- **Spray notices refresh every 6 hours, not after the server's import.** _Deferred 2026-12-16
  (spray notices layer; the user chose the fixed interval)._ The server imports SprayDays once a
  day (14:00 UTC), so a notice can reach the map up to 6 hours after it exists. Following the
  import would need the server to say when it last imported; hardcoding 14:00 UTC was ruled out.
  **Revisit if** users want new notices the same morning.

- **The count chip sits under the "ring" selection's check badge.** _Deferred 2026-12-16 (spray
  notices layer, Task 4 review)._ `pointsPlugin`'s `countChip` and the default selection check
  badge both go at the icon's top-right, and the check draws over the chip. The option's doc says
  to use `selectedStyle: "enlarge"` or `selectable: false` with it. Why: spray notices, its only
  user, aren't selectable. **Revisit when** a selectable plugin wants `countChip`.

- **A count chip can draw over a neighbouring badge.** _Deferred 2026-12-16 (spray notices layer,
  Task 4 review)._ Chips are their own layer above all the icons, so where badges overlap (adjacent
  sections around zoom 10), one badge's chip covers the corner of the next. Why: the number stays
  readable and the overlap is small; drawing each chip with its own icon needs one symbol layer
  for both. **Revisit if** users find crowded areas hard to read.

## Selection, cards and touch

- **iOS Safari: tap detection is unchecked on a real iPhone.** _Found 2026-11-25 (#41,
  `0.1.0-beta.24`)._ The tap flag reads the press, because iOS 18.2+ reports a tap's click as a
  mouse click (WebKit bug 282988), and a mouse move within 4 px and 1 s of a tap counts as part of
  it. Tested only in Chromium's touch emulation, the Android emulator and the iOS simulator, which
  turns clicks into touches and so only partly covers a real finger. Also unverified: Safari's
  `pointerType` for `element.click()`, and VoiceOver activation (map-sdk treats `""` as never a
  tap). Why: no real iPhone was available. It affects every host, monitor-map and the mobile app
  included. **Revisit when** a tester has an iPhone, or on any iPhone report. Check that tapping a
  monitor or an EV station leaves no hover card, that a tap elsewhere closes the station popup, and
  that a desktop-style click isn't taken for a tap.

- **Tab order to a click-pinned card.** _Deferred 2026-11-11 (#23 review)._ After a mouse click pins
  the card, Tab reaches the zoom controls and the List button before the card, and nothing announces
  how to reach it. From the feature list, Tab reaches it next. Why: it's non-modal and meets WCAG AA
  as it is. **Revisit on** an accessibility pass of the map or a screen-reader report.

- **The pinned card covers what's under it.** _Deferred 2026-11-11 (#23 review)._ The card can sit
  over list rows and controls, and takes wheel zoom over itself. Closing it with focus inside can
  leave `tabindex="-1"` on the map root. The options toolbar sits above the card, so it isn't
  covered. Why: that's what a pinned card does, and both are harmless. **Revisit on** an
  accessibility pass of the map, or if users report the card in the way.

- **No warning for `pickWith: "modifier"` without the card.** _Deferred 2026-11-11 (#25 review)._
  With the card off, a plain click in modifier mode only fires `featureclick`, so nothing visible
  happens. The README says to use them together. **Revisit if** a host gets caught by it (a dev-only
  `console.warn` on the first such click).

- **Shift-click does nothing on `pickWith: "click"` maps.** _Deferred 2026-11-11 (#25)._ MapLibre's
  box zoom takes every Shift press and suppresses the click. map-sdk turns a Shift release in place
  into a pick for `"modifier"` plugins only, so other maps behave as before. Cmd/Ctrl-click and a
  touch tap still add. **Revisit if** a host wants Shift-click in the default mode (extend the
  box-zoom pick to `"click"` plugins).

## Focus area

- **A focus point under a school, edge cases.** _Deferred 2026-11-12 (schools reviews)._ The focus
  row is left out only while the school's badge is drawn at exactly the focus point's coordinates. A
  camera on a world copy (longitude past ±180), focus coordinates that lost digits (a URL,
  `toFixed`), or a basemap or theme switch (until the map settles) bring the row back. The view
  summary may still count the place twice right after a bubble splits, until the next move. Why: the
  dashboard takes the focus point from the school feature itself. **Revisit if** the place shows
  twice in practice.

- **The wash at the poles and the date line.** _Deferred 2026-11-11._ The wash's world polygon stops
  at ±85°, so on the globe the polar caps stay unwashed, and a faint seam shows along the
  antimeridian when zoomed far out. Why: neither is visible at San Joaquin Valley zooms. **Revisit
  if** a host shows a focus area zoomed out to the whole globe.

- **Geometry checks are shallow.** _Deferred 2026-11-11 (focus area review)._ `focusAreaPlugin`
  checks the geometry type and a Point's coordinates, not each polygon position: bad positions fail
  in MapLibre's worker, not with a clear error. Its winding test assumes closed rings (GeoJSON
  requires them), so an unclosed ring could leave the area washed too. Overlapping or nested
  MultiPolygon parts punch overlapping holes, which may draw oddly. Why: sjvair.com's GeoJSON is
  valid and its region parts don't overlap. **Revisit if** a host passes hand-made or third-party
  shapes.

- **The focus point's list row has no "place" cue.** _Deferred 2026-11-11 (focus area review)._ Its
  row and accessible name are the label alone ("Lincoln Elementary"), among the monitors, so a
  screen-reader user can't tell it isn't a monitor. Why: the user chose the label alone. **Revisit
  on** an accessibility pass of the map, or if the list gets per-layer groups.

- **No faint tint inside the focus area.** _Deferred 2026-11-11 (options toolbar spec,
  "Deferrals")._ sjvair.com's pesticides explorer tints the inside of its focus shape; map-sdk draws
  only the line, the casing and the fade outside. Why: a tint would sit over the data, and the line
  and fade suffice. **Revisit if** the user wants the explorers' exact look.

## In-view test and feature list

- **Map views and shapes across the antimeridian.** _Deferred 2026-11-08 (in-view shapes spec)._ The
  in-view test (the feature list, the view summary, and the focus and hover tooltip anchors) treats
  lng/lat as flat, so bounds or shapes that cross 180° are measured wrong. Every SJVAir map shows
  the San Joaquin Valley. **Revisit when** a host map can pan across the date line: split bounds and
  shapes at 180° before testing.

- **Polygons with fewer than 3 points.** _Deferred 2026-11-08 (#18 review)._ The in-view test never
  counts a polygon ring with fewer than 3 points as in view, even with a vertex on screen. Valid
  GeoJSON rings have at least 4 positions. **Revisit when** a source is found sending degenerate
  polygons.

- **A faster in-view test for shapes.** _Deferred 2026-11-08 (#18 review)._ `inView` could skip the
  exact test when a shape's label point or whole bbox is inside the view. The bbox pre-check already
  rejects most shapes. Measured 2026-11-16: 2500 sections in view cost 0.70 ms median (1.60 ms max)
  per move for `features()` plus the in-view test (Chromium, 1200×800), well under a frame.
  **Revisit when** moving the map with many detailed shapes is measurably slow.

- **Arrow keys jumping to the nearest map feature.** _Deferred 2026-11-03 (milestone 1 spec)._
  Keyboard and screen-reader users reach features through the feature list (one tab stop, features
  in view). Spatial arrow-key navigation is tricky to get right and the list covers the need.
  **Revisit if** keyboard users find the list too indirect.

- **List button options leftovers.** _Deferred 2026-11-05 (#5 review); re-dated 2026-12-15 by the
  user._ Edge cases of `featureList`'s position and reveal that monitor-map's top-right setup and
  ordinary map sizes don't hit:
  - On a map under about 175px tall with the engine's controls, a top-right List button can sit past
    the map's bottom edge (the list shrinks, the button doesn't).
  - On a wide map, full credits plus several data credits can wrap along the whole bottom edge,
    under a bottom-left button or a left-hand panel's bottom (only the button's own corner and the
    far corner on its side are measured).
  - On a short map, a bottom-corner panel can grow under the selection bar.
  - Tab order stays engine controls → credits → List button. Getting the button before the credits
    means mounting it inside the engine's control container, which is rebuilt when `active` toggles.
  - The panel's offsets are the custom properties `--mapsdk-list-near`/`-far`; a host setting those
    names would move it.

  **Revisit when** a host allows very short maps or bottom-corner lists, or when data credits become
  non-blank.

## Toolbar and basemap

- **A middle, icons-only toolbar layout.** _Deferred 2026-11-11 (options toolbar spec,
  "Deferrals")._ The toolbar has two layouts, wide and narrow, chosen by the map's width. A third
  between them, showing only the group icons, is left out. Why: two are simpler to get right, and
  all five groups fit on an ~800px map, just over 48rem, with no wrapping (2026-11-13). **Revisit
  when** the wide layout looks cramped or wraps badly (long host labels, or more groups).

- **Plain-text map credits are almost invisible in a dark theme.** _Deferred 2026-12-27 by the user._
  MapLibre's credit bar keeps its light background, while credits that aren't links take the page's
  text color, which is light in a dark theme. Links set their own dark color and stay readable. Not
  new in 1.6.0. Why: no app that uses map-sdk has a dark theme. **Revisit when** one gets a dark
  theme.

- **Toolbar edge cases.** _Deferred 2026-11-13 (#29 reviews)._ A dropdown's height cap and side are
  measured only when it opens (a resize while open leaves them stale); a map with less than about
  12px below a trigger shows an empty dropdown; changing a group's `cluster` remounts it and loses
  focus; pieces mounted while the narrow panel is open aren't made inert; a Reset can write
  pollutant `"none"` when a host has no pollutants and no None row. Why: each is rare and harmless.
  **Revisit if** a host hits one, or on an accessibility pass of the map.

- **`basemap.resolve` and ids without a version.** _Deferred 2026-11-13._ A saved id is matched to
  its basemap by the id without `-v<n>`; an id with no version at all goes to the default basemap
  rather than its own. MapTiler's ids all carry a version today. **Revisit if** MapTiler adds
  unversioned style ids.

- **map-sdk's part of the family palette restyle.** _Deferred 2026-11-03 (the design pass spec);
  reviewed 2026-12-15 by the user: still waiting; recorded here 2026-12-17 (options restyle)._
  map-sdk's legends and tooltips should use the dashboard's token names (shadcn's, plus `--link`,
  `--highlight*`, `--card-border`, `--shadow-card`, `--shadow-lifted`, `--radius-control`,
  `--chart-1…5`, `--overlay`) and inherit the dashboard's theme; the coordinator's `DEFERRED.md`
  tracks the monitor-map and mobile parts. Why: it needs its own approved plan; the options
  restyle kept today's colours. **Revisit when** the user raises it.

- **Grouped radio choices.** _Deferred 2026-12-15 (HPI spec)._ `group` is read by `select` rows
  only. Why: the only host that needs headings uses a select. **Revisit when** a host wants
  headings in a radio list.

## Dropped

- **"MapTiler Cloud API key is not set" console warning.** _Found 2026-11-09; dropped 2026-12-15 by
  the user._ Every map open logs it: `@maptiler/sdk`'s `Map` constructor warns whenever the global
  `config.apiKey` is empty, and map-sdk puts the key on each map's requests instead
  (`maptilerKeyTransform` in `src/lib/view/create-gl-map.ts`), so two maps with different keys
  don't clash. The only ways to silence it were wrapping `console.warn`, which the user didn't want,
  or setting the global key, which the SDK's telemetry and helpers would then use for every map on
  the page. The warning stays; the README says a host may set the global key itself.

- **The demo page doesn't show the newer opt-in features.** _Deferred 2026-11-15 (the user, #32);
  dropped 2026-12-15 by the user._ Missing were `monitorsPlugin`'s `detail` and `figureLabel`, the
  chevron on checkbox rows with children, the narrow toolbar's `search` slot, and no-figure regions
  with the default "No data" label. The demo isn't shipped, so the package is unaffected.

- **Making `MapContext`'s newer members optional.** _Deferred 2026-11-08 and 2026-11-11; dropped
  2026-12-14 by the user._ Members added since the first betas (`focusedAnchor`, `anchorFor`,
  `pinned`, `unpin`, `togglePick`, `notice` and others) are required, so a test that types its own
  fake as a whole `MapContext` gets a type error on upgrade. The dashboard's and monitor-map's fakes
  use `as unknown as MapContext`, so they're unaffected, and optional members would make every
  caller handle their absence.
