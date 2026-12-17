# Plan: options menus restyle and per-type Marker Clusters (map-sdk 1.5.0)

Branch `feature/options-restyle` in `.worktrees/options-restyle`; design `docs/superpowers/specs/2026-12-17-options-restyle-design.md`. Spec: `docs/superpowers/specs/2026-12-17-options-restyle-design.md` (binding).

## Build, one commit per step, specs first
### Task 1: `OptionsMenus` (`menus.svelte.ts`): per-group open state keyed by row id, the starting state set the first time a group is shown (open if a child is on), `openGroup`, `toggleGroup`, and cleanup of gone groups (as `keepOnly`). Client specs.
Test: `npx vitest run --project client tests/client/options/menus.test.ts`, plus `npm run check` and `npm run lint`.

### Task 2: `OptionRows.svelte`, group rows: the chevron becomes its own button (`aria-expanded`, `aria-controls`, name from the new `mapsdk_options_group_toggle`, "{label} choices"). Ticking a closed group opens it; unticking never closes it; the label still flips the checkbox. Checkbox rows with children are unchanged.
Test: `npx vitest run --project browser tests/browser/options-toolbar.browser.test.ts`, plus `npm run check` and `npm run lint`.

### Task 3: `OptionsMenu.svelte`: drop the focus fallback for a folding group, which can no longer happen; keep the rest. Browser specs: open, close, starting state, all-off stays open, keyboard, axe.
Test: `npx vitest run --project browser tests/browser/options-toolbar.browser.test.ts`, plus `npm run check` and `npm run lint`.

### Task 4: Restyle in `OptionRows.svelte`: headings normal weight; heading icon in the icon column (text there when there is no icon); radios and select start at the heading's text; nested rows start at the parent's text; the guide line stays under the parent's checkbox. Browser specs check positions, narrow panel too.
Test: `npx vitest run --project browser tests/browser/options-toolbar.browser.test.ts tests/browser/options-toolbar-layout.browser.test.ts`, plus `npm run check` and `npm run lint`.

### Task 5: `en.json`: "Map Style"; new keys `mapsdk_options_clusters_monitors`, `mapsdk_options_clusters_spray_notices`, `mapsdk_options_group_toggle`.
Test: `npx vitest run --project unit tests/unit/data/messages.test.ts`, plus `npm run check` and `npm run lint`.

### Task 6: `settingsGroup` `clusters.types`: map-sdk's `monitors`/`sprayNotices` plus the host's `{ id, label, icon? }`; a group row with id `clustered` over `clustered:<id>` checkboxes, all on; no `types` leaves today's checkbox. Client specs.
Test: `npx vitest run --project client tests/client/options/presets.test.ts`, plus `npm run check` and `npm run lint`.

### Task 7: `carryClustered(values, settings)`, exported from the root: a saved boolean `clustered` becomes every type's key, and the old key goes. Unit specs.
Test: `npx vitest run --project unit tests/unit/options/values.test.ts`, plus `npm run check` and `npm run lint`.

### Task 8: Demo: per-type clusters wired to monitors and spray notices; update the e2e Monitors test and add one for the cluster list.
Test: `npx playwright test --project chromium -g toolbar`, plus `npm run check` and `npm run lint`.


## Docs and ride-alongs
### Task 9: README: the toolbar section (dropdown groups, `types`, the helper, "Map Style"), the examples and their spec, the 1.5.0 "Changes" (every new key, the changed text and behaviour, the new option and export, nothing removed). Bump `package.json` to 1.5.0.
Test: `npx vitest run --project unit tests/unit/readme-examples.test.ts`, plus `npm run check` and `npm run lint`.

### Task 10: `CLAUDE.md`: "No flakes", "Check before designing", "Don't design around breaking another SJVAir repo"; the Options paragraph updated.
Test: `npm run lint`, plus `npm run check` and `npm run lint`.

### Task 11: `docs/working-notes.md` "Releasing" lines and the `pointsPlugin` `legendThresholds` note; `DEFERRED.md` palette restyle entry.
Test: `npm run lint`, plus `npm run check` and `npm run lint`.


## Checks
- Per step: only the touched spec files, `npm run check`, `npm run lint`. `npm run test:bundle` before each commit under `src/lib`.
- At the end: `npm test`, `test:bundle`, `test:licenses`, and e2e for Chromium and Firefox. Any failure is fixed at its cause, never rerun.
- After screenshots of every menu (Pollutant, Monitors, Layers with and without weather, Settings with clusters open and closed) shown to you next to the befores.
- A code review of the branch; real problems fixed before anything else.

## Needs your yes each time
- Push and the PR, the merge (through GitHub), the 1.5.0 release, deleting the worktree.
- I tell the coordinator the PR, the release and the final key list.

Execution: inline, as one session. The steps build on each other in the same few files, so subagents would mostly wait on each other.
