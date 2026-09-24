# Isolated extension checks

Install the repository's existing development dependencies, then run from the repository root:

```sh
node --test tests/fill-race.cjs
node node_modules/typescript/bin/tsc --noEmit
node node_modules/webpack/bin/webpack.js --config webpack.prod.js
```

The Node entrypoint includes the storage/queue regression suite. It tests real TypeScript modules with synthetic storage and controlled promises, including failed writes, concurrent callers, replacement undo, invalid imports, delayed typing and queued fills.

## Chrome integration fixtures

Use Playwright CLI with a dedicated headless Chromium-for-Testing profile and load **only this checkout's `dist` extension**. Never use a personal browser profile. Do not open visible test windows, steal desktop focus, interrupt typing, or move the user's pointer. Put the machine-specific browser configuration and profile under `output/playwright/security/`; do not commit them. The configuration must set `headless: true` and provide the Chromium executable plus `--disable-extensions-except=<absolute dist path>` and `--load-extension=<absolute dist path>` launch arguments. If headless extension loading is unavailable, report that verification limit rather than switching to a visible browser.

After building, start a fresh dedicated profile. Example, with a configuration prepared at the path below:

```sh
npx --package @playwright/cli playwright-cli --session job-fill-security --config output/playwright/security/chrome.config.json open about:blank --browser chrome --persistent --profile output/playwright/security/new-profile
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-regression.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-race.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-matrix.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-classic.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-workday.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-controls.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-storage.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-dates.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-remaining.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-classic-remaining.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-lifecycle.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-placeholder.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-autofill.js
npx --package @playwright/cli playwright-cli --session job-fill-security run-code --filename tests/browser-screening-defaults.js
npx --package @playwright/cli playwright-cli --session job-fill-security close
```

Run these sequentially in one session. The first browser script sets the shared routes, opens the extension popup and seeds synthetic answers. It closes other tabs **in that isolated session**. All HTTP(S) requests are fulfilled with synthetic HTML/local React or aborted. Later scripts depend on that setup. The race/storage scripts temporarily inject faults into this isolated service worker, never a personal extension installation. Fresh profiles avoid retaining fault-injection state after an interrupted test.

Coverage includes React-controlled text fill/clear on Workday, Greenhouse React and Lever-shaped forms; delayed lookup and dropdown typing; native selects, radios and multi-checkboxes; boolean false/true; Workday month/year controls; explicit synthetic file upload; protected editor portals; actual popup save failure; atomic replacement and undo; and rejection of forged DOM actions. Screenshot artifacts stay under `output/playwright/security/`.

These are loaded-extension integration tests, not live ATS certification. They do not prove every vendor/localization variant. Do not submit applications during testing. This checkout includes manual generic discovery for native text, select, radio and checkbox controls. Existing multi-choice dropdown answers represent ranked alternatives and select the first matching choice, not a new full multi-selection storage model.

The classic Greenhouse suite checks delegated host input/change listeners, not just DOM values. The additional Workday suite checks independent radio groups, a custom dropdown, and asynchronous drag/drop upload confirmation with quotes in the filename.

The date suite and four remaining-control suites also run standalone in a fresh isolated session. Run them after the original seven shared-setup suites: they install their own routes, and broad abort routes override earlier React routes. Dates cover Workday year-only, absolute month/day/year and relative-today fill/clear, including delegated host event state.

The remaining-control suites cover classic/React Greenhouse address and multiselect fill/clear, Lever placeholders/select/radio clear, Workday searchable selections, dynamic repeat insertion and widget remount, and actual popup aggregation across parent/cross-origin child frames. An unsupported frame is reported as unreachable. Workday English `Select One` placeholders and `aria-expanded="false"` are tested; clear fails honestly when a custom dropdown offers no empty option. Other locales and different custom reset controls still need site-specific evidence.

## Permission boundary

The integrated implementation adds `activeTab`, `scripting`, and `contextMenus` for explicit Fill on otherwise unrecognized sites. The right-click menu and popup action share the same Fill path. It injects only into captured documents that lack a receiver, never on Clear or from a host-page message. Host permissions remain unchanged. Actual toolbar or right-click invocation grants differ from opening `popup.html` in a tab: the fixture suite does not claim to test those grants on arbitrary origins. Review the permissions before installed use or publication.

## Integrated checks

`browser-body-replacement.js` verifies automatic discovery after the host replaces
its body during hydration. `browser-generic-repeats.js` checks saved employers
and links across dynamic additions, including an unanswered third entry and a
second Fill. `browser-workday-experience.js` checks filling the first experience
before adding the second, leaving an unanswered third entry blank, and filling
again without changing prior entries. These scripts are standalone CLI fixtures.

The generic, controls and matrix suites include an unavailable first dropdown
choice followed by a valid saved backup. Storage failure fixtures reject both
the mirrored write and its primary-only retry before checking draft preservation.
The auto-fill fixture checks the popup preference, replacement of existing
values, newly discovered fields, later manual edits, and the no-submit boundary.
The screening-default fixture checks built-in answers on Workday dropdowns and
radio groups, verifies unrelated compliance questions stay blank, and confirms
that no answer records are created.

Run `node --test tests/fill-race.cjs tests/matching.cjs` for storage, matching, cancellation and targeted manual injection checks. There are 18 distinct checks; the two entrypoints repeat ten shared tests (28 passing executions).

After the ATS suites, run `browser-generic.js`, `browser-matching-ui.js` and `browser-integrated-workday.js` through the same CLI. The generic fixture follows an ordinary employer link, verifies no discovery or fill before invocation (including resize), invokes the actual popup Fill handler, preserves manual entries/edit-then-clear, fills dynamically inserted fields only on demand, reports unsupported controls, clears native controls and never submits. It uses plain markup on a permitted host, not a modified production manifest. Matching UI coverage includes validation, failed-write draft retention, retry, independent answer drafts, truthful saved status and undo. Workday repeats use the exact saved section labels, including case; cross-vendor section normalization is not implied.

The final frame fixture uses an unpermitted third-party origin. Blank/inherited-origin frames are now reachable through manual injection and must not be assumed unavailable.

Known limits: password/file/custom controls without an adapter need manual entry; closed shadow roots and unpermitted third-party frames are not scanned. Enter confirmation currently applies to Greenhouse React text controls and the generic native fallback. Export/import remains answer-only; default documents are not included. Do not silently restore documents from a combined backup as separate non-atomic writes. Clear is explicitly confirmed and cannot be reversed by saved-answer history.

This implementation adds `webNavigation` for `chrome.webNavigation.getAllFrames({tabId})`, invoked only by the popup's user-triggered Fill/Clear action. The returned navigation metadata includes frame/document identifiers and URLs. The implementation uses only document identifiers, targets the captured documents, and retains no URLs or browsing history. It registers no navigation listeners and adds no host permissions. Chrome requires the permission for this API ([official reference](https://developer.chrome.com/docs/extensions/reference/api/webNavigation)). Review this permission before installing or publishing the extension; isolated fixture loading does not authorize changing the user's installed extension.

