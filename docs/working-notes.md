# Working notes

Things that cost time while building map-sdk and that the code doesn't say on its own. `CLAUDE.md`
has the architecture and the binding rules. Add a note here when something would catch the next
person too.

## Changes and hosts

- **Hosts that set nothing must see no change.** New behavior is opt-in per plugin, and each
  `featureclick` handler gets its own event object. When a change does reach every host (a legend
  heading, for example), say so in the README's "Changes".
- **A new `mapsdk_*` message key breaks a host's typed message table** (the dashboard keys one by
  message) when it upgrades. Name new keys in "Changes".
- **Check that an option reaches the screen.** A card-position option once passed its client tests
  and did nothing, because the tooltip never read it.
- **The README examples test type-checks the examples, but doesn't fail when the README lacks one.**
- **MapTiler's session id stays on,** even when a host turns telemetry off: MapTiler bills SDK maps
  by session.

## Unit, client and browser tests

- **Make sure each new test can fail:** undo the code under test for a moment. Several tests here
  first passed for unrelated reasons.
- **Runes compile only in `.svelte.ts`.** Reactive test helpers are in
  `tests/fixtures/sources.svelte.ts` (`TestSource`, `Flag`, `SchoolsTestSource`) and
  `tests/fixtures/effects.svelte.ts` (`rootEffect`).
- **The `client` project has no DOM:** no `MouseEvent`, `Image` or `document`. Duck-type event
  objects, and test anything that listens on `document` in the browser project. Marker images never
  load there.
- **`render()` gives no `container`** in the browser project: query with `page.getByRole` or
  `document`. `toHaveTextContent` with a string matches the whole text. Run axe on the component's
  root.
- **Browser specs don't show `console.log`.** Throw the state from a temporary test instead.
- **The real mouse stays where the last click left it.** A trigger drawn under it later opens on
  hover, and often only slow CI shows it. Call `tests/browser/park-pointer.ts` in `afterEach` in any
  hover-sensitive file. Adding a 300 ms wait helps reproduce it.
- **Before calling a flake fixed,** run `taskset -c 0,1 npx vitest run --project browser` several
  times.
- **Time a grace or delay from the event that starts it,** not from a fixed wait after a real
  pointer move: under load the move itself can outlast the grace. Record the event's `timeStamp` and
  check the gap (`tests/browser/lens.browser.test.ts`, "hover raises the lens").
- **Make a fake server's answers before the test starts its clock.** The methane plume test encoded
  its PNG after "the image arrives"; under load that alone outlasted the 1 s wait and failed CI. Time
  each stage under load (several runs pinned to one CPU) before deciding a wait is too short.
- **Theme tokens are unset in browser specs.** A "transparent" check on `--muted` passes whatever
  the code does, and `var(--border)` drops the whole border, so set the tokens in the test.
  Toolbar-fit tests also depend on fonts, so pin the label widths.
- **`themeColors` uses `#010203` as its sentinel,** so a test color of `rgb(1, 2, 3)` reads as
  unparseable.
- **Svelte effects flush on a microtask.** An event dispatched right after a state change can arrive
  before the effect that attaches its listener; wait first.
- **Fake timers in the `client` project** cover `setTimeout` and `performance.now`, not
  `queueMicrotask`; `await Promise.resolve()` flushes that.
- **Test paint expressions without a GL map** with `createExpression` from
  `@maplibre/maplibre-gl-style-spec` (see `tests/unit/plugins/style.test.ts`).
- **"No change" for an opt-in option is a file snapshot recorded before the change.**
  `tests/client/plugins/__snapshots__/points-count-chip.test.ts.snap` (the specs' first file
  snapshot; inline it would be ~400 lines) holds `pointsPlugin`'s layers and source properties
  without `countChip`, written by the first, failing run against the unchanged code. Record such a
  snapshot before touching the plugin, or it proves nothing.
- **To test that a flag clears, keep the feature's `refKey` and change its value.** Reloading
  without the feature proves nothing.
- **Test scales as pending and `"unavailable"` too,** not only loaded.
- **A store's `error` status outlives `dispose()`,** and so does its `retry()` closure: guard it, or
  a disposed store goes back to `loading` for good. Test `dispose()` during each kind of load (the
  first, and a reload after an entry type or reading change).
- **A time limit must not abort the run's own controller first:** an aborted run counts as cancelled,
  so its failure isn't reported and `status` stays `loading`. `withTimeLimit` aborts only the request.
- **Test a store's hang together with the map's metadata.** The provider has its own requests, and
  markers aren't drawn while the scale is pending. Answering "unavailable" on a timeout is no way
  out: the layer and the toolbar then wait 15 seconds or more before they ask again.
- **Test a retry with an entry type set before the first load** (a saved pollutant): the markers then
  ask for their scale as the map opens, so its failure is theirs too. And drop the held requests both
  just before and just after the retry.
- **To test an unanswered request in a browser,** hold it with `page.route` and move time with
  `page.clock` (`e2e/held-requests.spec.ts`).

## e2e tests

- **Fixture Alpha sits in a cluster at the demo's zoom:** zoom in first, with the `zoomTo`,
  `monitorPoint` and `clickMonitor` helpers in `e2e/demo.spec.ts`.
- **The API is stubbed from `e2e/fixtures/*.json`,** so a new endpoint needs a fixture. The stub
  style has no glyphs.
- **Playwright won't click `aria-disabled` controls.** Read-only toolbar tests click the element
  directly.
- **Time-bound fixtures go stale.** The spray store drops a notice once its window ends, so the
  stub moves `pesticides-notices-active.json`'s times to start an hour before now
  (`shiftNotices`). Do the same for any fixture the code filters by the clock.
- **Opening the List closes an open toolbar menu** (focus leaves it). Reopen the menu before using
  its rows again.
- **Before a `page.reload()`, wait for the maps' usage reports.** WebKit makes a page error ("due to
  access control checks") of a request sent just as the page starts to reload, and MapTiler's SDK
  sends one per map 2 seconds after it is made. The keyboard test failed once in CI by it (1.7.0);
  reproduced by calling `location.reload()` as the report was sent, never a millisecond later.
- **WebKit runs locally in CI's Playwright image:** `podman run --rm --network none -e HOME=/root -v
  "$PWD":/w:O <image in ci.yml>`, then `npx playwright test --project webkit` in `/w` (`:O` keeps the
  container's writes out of the worktree).
- **CI passes with a flaky test** (one retry), so read the log for "flaky" before merging.
- **`npx playwright test --project chromium e2e/x.spec.ts` reads the file as a project name.**
  Write `--project=chromium`.

## Touch and iOS

- **Never trust a click's own `pointerType`.** iOS 18.2+ reports a tap's click as `"mouse"` (WebKit
  bug 282988), and iOS also sends stray mouse events around taps. `click-pointer.ts`'s
  `isTouchClick` reads the recorded press. An empty `pointerType` (`element.click()`, keyboard
  activation) is never a tap.
- **Record presses on the canvas container, not the canvas:** MapLibre fires map clicks for presses
  on markers too.
- **Real taps in browser tests** go through `cdp().send("Input.dispatchTouchEvent", …)`, offset by
  `window.frameElement`'s rect. Desktop Chrome moves its real mouse back afterwards, which ends the
  tap's hover at once, so check tap-hover effects during the tap.
- **After a touch pan the map glides.** Wait until the projected point holds still over a few frames
  before clicking.
- **On a label tap, `pointerup` comes before the mousedown that moves focus.** A "press in progress"
  flag has to clear on `click`.

## MapLibre and MapTiler

- **Add an image before the layer or data that uses it.** MapLibre 5.24 reloads the tiles that use an
  image added late, and two reloads while a tile waits for its icons lose the tile's raw data: its
  symbols draw, but `queryRenderedFeatures` throws "Out of bounds. Index requested n=0" there, so no
  hover or click works until the next `setData`. Found as a WebKit flake in CI (1.7.0). `pointsPlugin`
  waits through `marker-images.svelte.ts`. A shapes layer's late check mark has its own source, which
  nothing asks about, so it isn't affected.
- **A test's stand-in for `Image` must call `onload`,** or the markers wait for it.
- **Box zoom swallows Shift-clicks.** `interactions.svelte.ts` handles it for `"modifier"` plugins.
- **`AttributionControl` reopens itself** when it first goes compact, and again when
  `setDataCredits` replaces it. Test with the control's defaults: `compact: true` skips the
  automatic opening.
- **`isSourceLoaded` can be true too early.** The `metadata` `sourcedata` event (and `content`, when
  the source has no layers) reports it before tiles reload. Count only tile and `idle` events when
  waiting for drawn data.
- **A source whose layers were removed sends no tile events.** Anything waiting on them needs the
  map's `idle` as a backstop.
- **`queryRenderedFeatures` still returns fills at `fill-opacity` 0.** The lens relies on that to
  find the township under its sections. Re-check after a MapLibre upgrade (last checked on 5.24).
- **A handler's timers can outlive `disable()`,** as the cooperative-gestures hint's does. Read the
  engine for `setTimeout` before toggling a handler at runtime.
- **The engine adds its controls on the map's `load`.** Until then its corner is empty, which means
  "not measured", not "no controls".
- **`featuresAt` leaves out cluster bubbles.** In a test, wait on `gl.queryRenderedFeatures`.
- **The "MapTiler Cloud API key is not set" warning comes from the `Map` constructor** whenever
  the global `config.apiKey` is empty, whatever the map's own key or `transformRequest`. Only the
  global key silences it, and that key is page-wide (telemetry, helpers), so it's left alone.
- **A still `canvas` source uploads its canvas again only when the canvas changes size.** The plume
  layers are added with a 1×1 canvas and the image is drawn on it later, at 2×2 or more, then
  `setCoordinates` asks for the frame (checked on 5.24, flat and on the globe). Drawing at the same
  size shows nothing without `play()` and `pause()`. The source takes an `HTMLCanvasElement` only.
- **Plume images are mostly empty** (the shading filled 17–41% of the width in nine measured), so size
  and place the shading, not the image.
- **The host places plugins around a plugin's first-added layer that still exists.** One that rebuilds
  its layers keeps a permanent one, added first, at the bottom.
- **A MapLibre popup's background and tip are always white,** so content in the page's own text colors
  can't be read in a dark theme until the host colors `.maplibregl-popup-content`.
- **`AttributionControl` sorts credits by length** and drops one contained in another, so their order
  can't be promised.
- **MapTiler basemap fonts** are `["Roboto Bold", "Noto Sans Bold"]`, `Roboto Regular` and so on.
- **`readableTextExpression` reads a feature's `value`,** which cluster features don't have (it
  gives the neutral's ink there). A cluster bubble's text picks its ink in JS from the level's
  colour (`levelChip(color).text`, the same `readableColor` rule), as the spray bubbles do.

## Svelte, layout and focus

- **Key `{#each}` by id or position, never by label:** equal labels throw `each_key_duplicate`.
- **An options menu's rows are drawn while its dropdown is hidden,** before a host's values may
  have arrived. Anything decided "when the person first sees it" (a `group` row's starting open
  state) waits for `menus.isOpen(menuId)`, not the first render.
- **Don't find a preset's own row by its shape.** `carryClustered` once took any group whose children
  are all `${id}:...` for Marker Clusters, and a host's own group, such as EV Chargers, matches too.
  Mark the row with a symbol key: `{ ...row }` keeps it and `structuredClone` drops it. Add it with
  `Object.assign`, since an object literal typed `OptionRow` refuses an unknown key.
- **Props are live.** Don't read one in an effect's cleanup; capture it in the effect.
- **An effect that calls a setter must not track what the setter writes.** Wrap the call in
  `untrack`. One such bug showed only with a GL map attached.
- **Reactive answers from the GL map's rendered features** come from a cache refreshed on `idle`.
  Bump the counter on setup too, or a plugin added at a still view never updates. Test each toolbar
  toggle that adds or removes a plugin without moving the camera.
- **A `ResizeObserver` callback that moves layout must wait for `requestAnimationFrame`,** or it
  logs "ResizeObserver loop completed". CI doesn't fail on that, so test with a window `error`
  listener in `controls: "engine"`.
- **CSS is scoped per component.** In a recursive component, a selector meant for the child
  instance's rows gets pruned; use `:global()` for the inner part.
- **Chrome fires `focusout` while a removed node is still attached.** `MapTooltip` keeps a
  focus-inside flag and clears it a microtask later.
- **Move focus only for a synchronous user event:** a pin made after an `await` must not steal it.
  Set `tabindex` just before `focus()` and remove it on `focusout`, since a standing `tabindex="-1"`
  makes clicks on the card's text take focus.

## Lens and cards

- **A hover lens lists nothing.** `shapesLens.features()` is empty until the lens is pinned. Use
  `itemFor` for card and tooltip features, and test under a hover lens as well as a pinned one.
- **A card isn't drawn at `pinned.lngLat`.** `MapTooltip` draws a listed item at `hoverAnchor`,
  recomputed when the bounds change. Check the rendered position.
- **`MonitorReadingBox` is shared** by the monitor, cluster, collocation and fire tooltips. A change
  there changes all four.
- **A lens whose `parents` source goes null during a reload releases its pin.**

## Scales, legend and "No data"

- **`scale: null` isn't "no scale".** It resolves to `NO_SCALE`, a truthy scale with no levels:
  shapes draw, and `legend()` returns null. Treat null, `"unavailable"` and `NO_SCALE` separately.
- **Per-item no-figure options follow the drawn `noFigure` flag,** not `level === NO_LEVEL`. A
  `ScaleRef` scale is null while loading or unavailable, so the level alone leaks the reason into
  the row.
- **Legend sections are shared between equal `ScaleRef`s.** A shared section takes the first
  member's values, so a test has to put the member that sets the value second.
- **Text on a level color uses `readableTextExpression`,** never a theme token.
- **`pointsPlugin` has no `legendThresholds`.** Only `shapesPlugin` (and the presets on it) can
  hide a blocks legend's threshold text.

## SDK

- **Some endpoints wrap their body in `data`, some don't.** `getPesticidesMeta` (like the other
  meta calls) unwraps `{ data }`, so its e2e fixture has the wrapper; `getActivePesticideNotices`
  returns the bare `FeatureCollection`. Check the SDK's `jsonCall` vs `apiCall` before writing a
  fixture.
- **Testing against an unreleased `@sjvair/sdk`.** The SDK's JSR package isn't on npm, so build an
  npm tarball from the sdk-js worktree with dnt (`@deno/dnt`): name `@jsr/sjvair__sdk`, the
  version being tested, entry points from every `deno.json` export, `shims: {}`, no tests, no type
  check, `declaration: "separate"`, the SDK's own import map. `npm pack` the output, then in this
  repo `npm install --no-save "@sjvair/sdk@file:<tarball>"` and `rm -rf node_modules/.vite`.
  `npm ci` or `npm install` puts the pinned version back, so redo it after either. Never commit it:
  `package.json` and `package-lock.json` must have no `file:` entry. Check with
  `git diff package.json package-lock.json`.
- **The server's keys differ per reading.** Temperature is `temperature_f`/`temperature_c` and dew
  point `dew_point_f`/`dew_point_c`; humidity, wind speed, wind direction and precipitation use
  `value`. Fixtures must use the real keys, or markers show no number.
- **A min-null level is unbounded below.** The weather scales' "Freezing" has no `min`; code that
  walks levels by `min` (`levelFor`, the range colour step) has to treat it as the base, and a
  missing value must be tested explicitly, since a sentinel such as -1 collides with real
  sub-zero readings.
- **`$effect.root` does nothing under server compile,** so a rune helper that depends on it
  returns undefined in a server-project test. `weatherStationsOptions` creates its per-map state
  inside `$effect.root` (so the browser tracks it even when first made in a host's `$derived`) and
  falls back to `created ??= make()` when the root's callback never ran (server compile); the
  answers are cached per `MapContext` in a `WeakMap`.

## Releasing

Every push, merge, tag and release needs the user's own yes (`CLAUDE.md`).

- **The version bump goes in the PR with the changes it releases,** with the README's "Changes".
- **`gh release create --target` needs the full commit SHA.**
- **`release.yml` runs all of `ci.yml` again,** so a flaky test can stop a publish after a green PR.
  If the publish job was skipped, nothing was published.
- **To re-create a release that never published:** confirm the version isn't on npm, delete the
  release with `--cleanup-tag`, check the tag is gone from `origin`, then create it again.
- **`gh release edit` on a published release doesn't publish again.**
- **A release takes about 13 minutes to reach npm:** the workflow reruns `ci.yml` first. A host's
  pin waits for it. The publish log shows `+ @sjvair/map-sdk@x` minutes before npm lists it.
- **npm can serve cached dist-tags,** even with `npm view … --prefer-online`. Check
  `https://registry.npmjs.org/-/package/@sjvair/map-sdk/dist-tags` instead.
