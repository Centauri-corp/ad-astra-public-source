# NASA scientific intelligence integration — issue #68

Scope: public NASA data only; no affiliation, endorsement, patent rights or new agreement implied.

Phase 1: internal NASA POWER daily point adapter (historical solar radiation and temperature), bounded GET to fixed source, max 31 dates and 256 KiB response, null missing values, source URL, UTC retrieval time, units and SHA-256 of upstream bytes. SHA is a fingerprint, not an independent validation or persisted source version.

Run in authorized test environment: `node --test test/nasa-power.test.cjs` then `node scripts/nasa-power-evidence.cjs 38.68 -121.08 20240101 20240102` (example public site coordinates, not customer location). Verify units and upstream metadata against POWER docs https://power.larc.nasa.gov/docs/services/api/. Save restricted execution evidence to existing CRC evidence mechanism with exact commit, timestamps, retrieval status and source version. Do not expose internal logs or submit personal coordinates without authorization.

Existing AA-OPS-001 / CRC master #25 and issue #68: reconcile this PR under current worker rather than adding a schedule. Run live smoke test only in scoped authorized worker; persist validated data and citations through canonical Intelligence OS source ingestion before enabling customer use. No new customer product ID, external CRM write, new spending authority or release flag. Existing F60/F70/F80 release gates remain unchanged.

Next: Earthdata/GIBS, planetary archive, space weather, model evaluation (Prithvi/Surya), engineering software/GMAT. Check resource licenses, compute costs, access terms, dataset provenance, export restrictions, third-party content and privacy before activation. Research collaborations, facilities and commercial patent licensing require separate written NASA agreements. NASA marks/endorsement not authorized. This branch does not activate these later sources or models.
