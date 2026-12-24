# Methane plumes layer

_2026-12-24, approved by the user the same day._ For release 1.6.0. Needs `@sjvair/sdk` 5.6.0 and a server with sjvair.com #377.

## Intent

A map layer of the methane plumes Carbon Mapper has seen in the San Joaquin Valley in the last 12
months: where each one was, how big, and when. Each is a snapshot from an aircraft or satellite pass,
up to a year old, shown beside live monitor readings, so its date must be plain. monitor-map adds the
layer for every host, and mobile gets it through monitor-map; other hosts can use the preset too.

## The user's decisions

- (2026-12-23) Only each source's newest plume, no stepping through older ones. Only sources whose
  newest plume is within the last 12 months (the server does this). Explorer links stay, though
  signed-out visitors reach the sign-in page first.
- (2026-12-24) The layer is off when the map opens.
- (2026-12-24, "for now") **Plumes only, enlarged when zoomed out.** No sector badges or icons.
  Chosen on a live test map against true-size plumes and hexagon markers that turn into plumes.
- (2026-12-24) **Clicking a plume opens a popup that stays open,** with the explorer link for that
  source's area. **No links in the legend.**

## Goals, non-goals, anti-goals

- **Goals:** a person can find every source at any zoom, sees the real plume shape, and can read its
  sector, date, rate and how often it was seen. Carbon Mapper is credited whenever the data shows.
- **Non-goals:** older plumes; sector filters (note for later: the server answers `sector: []` with
  every source, so a host that lets people untick every sector must show none itself); clustering;
  selecting sources; a general raster plugin (`DEFERRED.md`'s trigger hasn't fired).
- **Anti-goals:** naming a nearby dairy, facility or operator; a plume that reads as a live reading;
  mixing up a source's rate and its plume's; a methane failure affecting the rest of the map; any
  change to the explorers on sjvair.com.

## What was checked

- **Local data (22 sources, all with images).** Images are 115-117 px square, one 279 px. In the nine
  measured, the shading fills 17-41% of the image's width. The explorer enlarges the whole image to
  18 px, which leaves a 3-7 px speck, so this layer measures the shading and enlarges that.
- **MapLibre 5.24 on monitor-map's globe setup, in Chromium.** One source per plume draws correctly
  flat, and tilted 50° and turned 60°. A static `canvas` source (`animate: false`) holding the image
  trimmed to its shading draws the same picture as an `image` source, with one download per plume.
- **The source's `rate` looks like an average that counts observations with no plume as zero.** This
  is inferred from local data, not from Carbon Mapper's documentation: for the four sources detected
  once, `rate` equals the plume's rate times `det`/`obs`. The two rates can be far apart (7 ± 2
  against 432 ± 129 kg/h).
- **`det` and `obs` count dates, not passes.** The importer reads `detection_date_count` and
  `observation_date_count`, so two flights in one day count once. The explorer says "passes".
- **monitor-map** passes no `card` to `MapView`, so links in the hover card can't be clicked there.
  Its EV stations open their own popup from `featureclick`; methane can do the same. Turning `card`
  on would pin cards for every layer.

## Approaches

1. **Plumes only, enlarged when zoomed out** (picked). Real shapes at every zoom. Costs: zoomed out,
   a plume covers more ground than it did, and the map doesn't show the sector.
2. **Hexagons in the sector's color, then plumes from zoom 12.** Easy to find and shows the sector,
   but the plume appears only close in.
3. **Plumes at true size.** Honest about size, but nearly invisible at the opening zoom.

To draw them: one static canvas source per plume (picked). One shared canvas for the view, as the
explorer has, assumes a flat map with north up. Map icons don't lie on the ground.

## Design

### Store: `createMethanePlumesStore({ refreshIntervalMs?, now? })`, from `./stores`

- `getRecentMethaneSources()` with no filter, and `getEmissionsMeta()`. The sources never wait for
  the meta, and a failed meta is asked for again as the spray notices store does.
- The spray notices store's rules for init, pause, resume, abort and dispose. Refetches every 6 hours
  and on a return to the tab past that. There is no per-source clock.
- A failed first load, including the 404 from a server without #377 or without data, is
  `{ state: "unavailable", reason: "methane-plumes" }`; the next refresh tries again. A failed
  refresh keeps the plumes.
- Exposes `status`, `meta` (the `methane` object, or null), `initialized` and `dataSource`. Each
  feature has the server's properties plus `refKey` (`feature:<id>`), `lng` and `lat`, an empty
  `name` for the preset to fill (the server's is Carbon Mapper's code), and a null `value`: no scale
  applies.

### Plugin: `methanePlumesPlugin({ id?, source, meta, layerLabel, tooltipOnTouch? })`

Default id `methane-plumes`. Its own plugin, not built on `pointsPlugin`. Never selectable.

- **Images** are loaded with `fetch` (mobile's native HTTP doesn't cover `<img>`), at most 8 at once,
  only while the plugin is set up. Each is measured, trimmed to its shading and kept per plugin by
  URL, so a basemap switch downloads nothing again. This is the one exception to "Presets never
  fetch"; `CLAUDE.md` says so.
- **Size:** the shading's longer side is at least 24 px, growing around the shading's own center, and
  true size once that is bigger. It follows the zoom continuously. On a tilted map it lies on the
  ground, so it looks shorter.
- **No image** (null, failed, unreadable, or fully transparent): a small dot at the source's point in
  its sector's color, neutral for an unknown sector. A source is a dot until its image arrives. A
  failed image is tried again on the next refresh.
- **Hover and clicks** use an invisible target per source that covers the drawn plume and is never
  smaller than 24 px across. Newer plumes draw, and are picked, above older ones.
- **List:** every source, named "{sector} methane source, {county}", with the plume's date where a
  level would be. `properties(refKey)` gives `featureclick` the source's properties.

### Card: `MethanePlumeCard`, exported from the root entry

```
Oil & gas methane source
Kern County

Newest plume      Sep 13, 2026
  Rate            1,490 ± 142 kg/h
All observations
  Average rate    85 ± 11 kg/h
  Plume seen      4 of 30 days observed

See this area in the explorer →
Data by Carbon Mapper®
```

- The date comes first and has its year, as the window can span two. `plume.date` is a calendar day:
  it is shown as given, never shifted by a time zone.
- Rates are the server's `rate_text`, which covers a missing rate ("rate not estimated"). "Average
  rate" has a short explanation: "Carbon Mapper's estimate for this source over all the days it was
  observed, not this plume's rate." It doesn't state the zero-counting, which is only inferred.
- "Days observed", not the explorer's "passes", because the numbers count dates (the user,
  2026-12-24).
- "Sign-in required" is the explorer link's `title`, the browser's own tooltip (the user, 2026-12-24).
- The link is `methaneLinkUrl(methane, "source_area", { lat, lng })`, shown only where it can be
  clicked: in a host's popup, or in `MapView`'s pinned card. The hover card leaves it out. Without
  the meta there is no link.
- **Props:** `source` (the feature's properties, below), `meta` (the store's, or null), `messages`,
  `format`, and `link` (default false; true shows the explorer link). It reads no Svelte context, so
  a host can `mount()` it in a popup outside `MapView`. It follows its props: a host that passes
  `meta` reactively sees the link appear when the meta arrives while the popup is open.
- **Properties:** the store adds `lng` and `lat`, the source's own point, to the server's
  properties. `featureclick`'s `properties` hold the same values, so the link never depends on the
  event's `lngLat`, which may be the clicked point.
- A host opens the card in its own popup from `featureclick`. `tooltipOnTouch: false` keeps a tap
  from showing the hover card as well.

### Legend

Title `layerLabel`; one decorative plume swatch reading "Newest plume from each source"; a second
row, a dot reading "No plume image", only while one is drawn. The note: the server's `recent.label`,
then "Shaded by methane concentration, and drawn larger than life when zoomed out. Snapshots from
flights and satellites, not live readings or annual totals." With no sources it adds "No plumes seen
in this period". No links. Unavailable reads "Methane plumes couldn't be loaded."

### Credit

`MapPlugin` gets an optional reactive `credit` (`{ text, url? }`). The map's attribution control
shows it with the dataset credits, linked when the URL is `http(s)`, and escaped. The plugin sets no
`dataset`, whose catalog text would also credit CARB. The text and URL come from
`meta.attribution`; until the meta loads, or if it fails, the text is the message
`mapsdk_methane_credit` ("Data by Carbon Mapper®"), so the data is never shown uncredited.

### Options: `methanePlumesOptions(map, { key?, icons? })`

A checkbox, "Methane Plumes", key `methanePlumes`, off. The host brings the icon.

### Around it

- `@sjvair/sdk` moves to 5.6.0 (dev) and `^5.6.0` (peer).
- New `mapsdk_methane_*` messages for every string above.
- The demo gets the layer, a click popup, and `/media/` in the Vite proxy. An e2e fixture covers both
  endpoints and an image.
- README section, example and "Changes": the SDK peer, the new messages, `MapPlugin.credit`, and
  that the layer needs sjvair.com #377. Until that is deployed, turning it on shows the unavailable
  line and nothing else changes. It also says the plume images load only on origins the image server
  allows (in production, sjvair.com and www.sjvair.com); elsewhere every source stays a dot.
- Ride-along from 1.5.1: the `docs/working-notes.md` lesson on marking a preset's row with a symbol
  key, and `CLAUDE.md`'s line on `carryClustered` reading `settingsGroup`'s marked row.
- `DEFERRED.md`: at the opening zoom, western Kern's plumes overlap into one clump and separate by
  about zoom 9. Revisit if people can't pick out sources there, or when the number of sources grows.

## Testing

Beyond the usual store, option and message tests: the size rule at several zooms; the image paths
(null, failed, transparent, slow, torn down while loading, basemap switch without new downloads); an
unknown sector; null rates; the date near midnight Pacific; the credit with and without the meta;
the link only where it can be clicked; and an unavailable layer leaving the others alone. Each is
checked to fail without its code.

## Left to the builder

File layout, the internal shape of the image loader, how the hover target follows the drawn size, the
swatch's drawing, and exact message keys.
