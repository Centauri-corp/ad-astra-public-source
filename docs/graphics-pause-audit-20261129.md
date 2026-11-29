# Public graphics audit — 2026-11-29

Audited public CGI candidate `87b30155a571d7fff0c03e226b9b18533c2d474a`. The “Pause orbital study” button reset the rendered pose to its beginning, and Play started again instead of resuming. The fix retains the last displayed elapsed time during explicit pause and subtracts it from the new start time on resume. Existing twelve-second active-play limit, off-screen/hidden-tab resets, static fallback and reduced-motion controls remain.

Regression checks reproduce the original defect by comparing drawing-command hashes and compare resumed output with an uninterrupted reference timeline. All 91 public tests and `npm run check` pass. The optional `CHROMIUM_EXECUTABLE=/usr/bin/chromium node scripts/check-cgi-study-browser.cjs` check renders the actual homepage component and scripts, verifies stable paused pixels, changed resumed pixels, reduced motion and mobile overflow, with zero page errors. It passed in Chromium 154.0.8037.57. This component fixture is not full-site or authenticated customer acceptance.

This remains a Canvas 2D conceptual orbital study. No photorealistic 3D/4D claim, public promotion or independent release approval is implied. The separate native CGI audit is documented in the internal repository at `docs/graphics/raw-source-audit-20261129.md`. Reconcile this delta into the intended canonical release before publishing.
