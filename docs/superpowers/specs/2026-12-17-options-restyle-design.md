# Options menus restyle and per-type Marker Clusters

Date: 2026-12-17. Branch `feature/options-restyle`, from `main` at `36e4769` (`@sjvair/map-sdk`
`1.4.0`). Release: `1.5.0`.

## Intent

The user (2026-12-16, recorded in monitor-map's `DEFERRED.md`): "The settings need to be adjusted
to better match the rest of toolbar options. No bold text, icons aligned with each other, and
options one more indent in from the icons (should probably line up with start of text). Also, turn
marker clusters into a dropdown with toggles for each data type."

The options menus should read as one family in every host: the restyle applies to every menu built
from map-sdk's rows (monitor-map's toolbar now, the dashboard's Map toolbar when it upgrades; the
user, 2026-12-17). Marker Clusters becomes a list with a switch per data type, offered by map-sdk's
`settingsGroup` so every host can use it.

## Goals

1. **Restyle** (`src/lib/options/OptionRows.svelte`):
   - Headings (a select's label, a labelled radio group's heading) are normal weight, not bold.
   - A heading's icon sits in the same column as a checkbox row's icon.
   - The choices under a heading (the Theme radios, the Basemap select) start where the heading's
     text starts.
   - Nested rows (a `group`'s children, a checkbox row's children) start where the parent's text
     starts, whether or not the parent has an icon. The guide line stays under the parent's
     checkbox.
   - Unchanged: the Pollutant radios (no heading), plain checkbox rows, separators, the Reset and
     action buttons, colours.
   - Mockups (the demo with the proposed CSS injected) were shown to the user on 2026-12-17:
     the main checkout's git-ignored `.superpowers/menus/after.css` gives the geometry. A row's checkbox starts at 0.75rem, its icon
     at 2.25rem, its text at 4rem (1rem control, 1.25rem icon, 0.5rem gaps).
2. **"Basemap" reads "Map Style"**: the text of `mapsdk_options_basemap` changes; the key and every
   code name (`basemapOptions`, `basemapKey`, `map.basemap`) stay (the user, 2026-12-17: "basemap"
   is the code's name for the setting, the text is the wording people read).
3. **`group` rows become dropdowns, for every host** (the user, 2026-12-17): the Monitors menu's
   Reference-grade and Low-cost groups, and the new Marker Clusters group.
   - The chevron is its own button and opens or closes the children. The checkbox keeps doing what
     it does today: checked turns every child off; unchecked or partly checked turns every child on.
   - Turning the last child off leaves the list open. Ticking a closed group's checkbox (turning
     every child on) opens its list; unticking never closes it (the user, 2026-12-17).
   - A click on the row's words flips the checkbox, as on every other checkbox row; only the
     chevron button opens and closes the list (the user, 2026-12-17). The row stays a `<label>`
     around the checkbox, with the chevron button beside it.
   - Starting state: open if at least one child is on, closed if none, decided the first time the
     group is shown on the page. After that it stays as the person left it.
   - The open state lives in the toolbar's own menu state (`menus.svelte.ts`, chosen by the user
     over per-row state and over host values): kept while the page is open, across closing and
     reopening the menu, shared by the wide dropdown and the narrow panel, never saved, never
     changed by Reset.
   - A checkbox row with children (the weather row's readings, monitor-map's EV Chargers levels)
     keeps today's behaviour: children show only while it is on, and its chevron is only a sign.
     Its children mean nothing with the layer off, and it has a value of its own.
4. **Per-type Marker Clusters in `settingsGroup`** (`src/lib/options/presets.ts`):
   - `clusters` takes an optional `types` list. With it, Marker Clusters is a `group` row (label
     `mapsdk_options_marker_clusters`, the host's `clusters.icon`) over one checkbox per type, in
     list order. Without it, the row stays today's single checkbox on `clusters.key` (default
     `"clustered"`), default on.
   - map-sdk's own types are `monitors` and `sprayNotices`, labelled by map-sdk with the new keys
     `mapsdk_options_clusters_monitors` ("Monitors") and `mapsdk_options_clusters_spray_notices`
     ("Pesticide Sprays"). A host's own type gives `id`, `label` (already translated) and `icon`
     (the user, 2026-12-17: map-sdk names its own presets' labels).
   - Each type's key is `${key}:${id}` (`clustered:monitors`, `clustered:sprayNotices`,
     `clustered:ev`), default on. A host reads each key and passes it to that layer's cluster
     option (`monitorsPlugin`'s `clustered`, `sprayNoticesPlugin`'s `cluster`, its own).
   - A carry-over helper, exported from the root entry, turns a saved single `clustered` into the
     per-type keys: given the values and the settings preset, when the values hold a boolean at
     the clusters key and the preset has per-type keys, it sets each type's key to that boolean and
     removes the old key. Hosts call it before their own saving logic (monitor-map before
     `pruneSaved`, the dashboard when it reads a tile's options). map-sdk owns the key names, so it
     owns the translation.
5. **Ride-alongs on this branch** (from the coordinator's handoff, the user's yes 2026-12-17):
   - `CLAUDE.md`: the "No flakes" rule (the user, 2026-12-16), and the two rules the user set on
     2026-12-17, in the coordinator's wording: **Check before designing** and **Don't design around
     breaking another SJVAir repo**.
   - `docs/working-notes.md`, "Releasing": `gh release edit` on a published release doesn't
     publish again; a release takes about 13 minutes to reach npm (the workflow reruns `ci.yml`
     first), so a host's pin waits for it; the publish log shows `+ @sjvair/map-sdk@x` minutes
     before npm lists it; npm can serve cached dist-tags even with `--prefer-online`, so check
     `https://registry.npmjs.org/-/package/@sjvair/map-sdk/dist-tags` (replaces the current
     dist-tags line). Elsewhere in the notes: `pointsPlugin` has no `legendThresholds`.
   - `DEFERRED.md`: map-sdk's part of the family palette restyle (legends and tooltips on the
     dashboard's token names, inheriting its theme), deferred 2026-11-03 by the design pass spec,
     reviewed 2026-12-15 by the user: still waiting. Revisit when the user raises it; it needs its
     own approved plan. This work keeps today's colours.
6. **Release 1.5.0**: the version bump and the README's "Changes" go in this work's PR.

## Non-goals

- The palette restyle (above), the "Toolbar edge cases" and "Grouped radio choices" entries in
  `DEFERRED.md`.
- Any change in monitor-map, mobile or the dashboard (read only).
- Saving the dropdowns' open state, or putting it in the values.

## Anti-goals

- A design shaped to spare a host from adapting. Hosts adapt in their own sessions (the user,
  2026-12-17).
- A group that can't be reopened once every child is off (today's fold).
- Bold or out-of-line rows coming back in any menu.

## Approaches considered

For where a dropdown's open state lives (the user picked A, 2026-12-17):

- **A. The toolbar's menu state** (`OptionsMenus`). One per toolbar, already holds which menus are
  open; kept across closing a menu, shared by wide and narrow, outside the values. Chosen.
- **B. Inside each row.** Simplest, but rows unmount when a menu closes, so it forgets each time,
  and wide and narrow disagree.
- **C. In the host's values** (`open:clusters`). Hosts would save it and Reset would change it;
  it's how the menu looks, not a map setting.

For the dropdown itself (the user picked B, 2026-12-17): A, keep today's `group` (children only
while one is on), or B, a chevron that opens and closes independently of the values. B, because
with A turning one type back on takes two steps.

For the type labels: hosts supplying every label (to avoid new keys) was rejected by the user as
designing around host breakage; map-sdk names its own types with new keys of their own, rather than
reusing `mapsdk_options_monitors` (the menu's name) and `mapsdk_spray_notices_row` (the Layers row),
so each wording can change alone.

## What hosts will need (from map-sdk's side)

The release notes and the coordinator get all of this.

- **New message keys:** `mapsdk_options_clusters_monitors`, `mapsdk_options_clusters_spray_notices`,
  and the chevron button's name (below). A host that supplies a full message table must add them.
- **Changed text:** `mapsdk_options_basemap` reads "Map Style". A host with its own copy of the
  text (the dashboard's `messages/en.json`) changes it there to match.
- **Changed behaviour:** every `group` row is a dropdown with its own chevron button, starting open
  only if one of its children is on.
- **New option:** `settingsGroup`'s `clusters.types`, the per-type keys `${key}:${id}`, and the
  carry-over helper. A host that wants per-type clusters passes `types`, reads each key into its
  layer's cluster option, and calls the helper on saved values. Without `types` nothing changes.
- **Styling:** no host CSS changes; every host gets the restyle on upgrade.

## My calls (the user can change these)

- **The chevron button's accessible name**: a new key `mapsdk_options_group_toggle`,
  "{label} choices", with `aria-expanded` and `aria-controls` on the children. Its name differs from
  the checkbox's, so the two controls aren't announced alike.
- **The helper's name and shape**: `carryClustered(values, settings)`, returning new values; it
  does nothing when the values have no boolean at the clusters key or the preset has no per-type
  keys.
- **The `types` entry shape**: `{ id: "monitors" | "sprayNotices", icon? }` for map-sdk's types,
  `{ id, label, icon? }` for a host's. An unknown id without a label is a type error.
- **The group row's id** when per-type: the clusters key (`clustered`), so the old single
  checkbox and the new group sit in the same place; the group id is never a values key.
- **A heading without an icon**: its text sits at 2.25rem, where a checkbox row's icon would be,
  and its choices start under that text, as a checkbox row without an icon puts its text there.
  The mockup only showed headings with icons.
- **Version** `1.5.0`: new options and keys, a changed behaviour, nothing removed.

## Left to the builder

- The CSS that gives goal 1's geometry, in `OptionRows.svelte` (the mockup CSS is a guide, not the
  code); keep the focus ring, hover background and narrow panel right.
- Where the "first shown" starting state is recorded in `OptionsMenus` (keyed by the group row's
  id), and forgetting groups that are gone, as `keepOnly` does for menus.
- The focus rules in `OptionsMenu.svelte` that handled the old fold (focus to the group's checkbox
  when its children vanished): keep what still applies, drop what can't happen.
- Tests: values and preset specs (`tests/unit/options/values.test.ts`,
  `tests/client/options/presets.test.ts`), the toolbar browser specs
  (`tests/browser/options-toolbar*.browser.test.ts`, including axe), the e2e Monitors test
  (`e2e/demo.spec.ts`, "toolbar: Monitors' rows filter the map's monitors"), the README examples
  spec. The demo's toolbar shows per-type clusters so the e2e and screenshots cover them.
- After screenshots of every menu (Pollutant, Monitors, Layers with and without weather, Settings
  with the cluster list open and closed), shown to the user before the PR.
