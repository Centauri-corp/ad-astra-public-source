# Public website upgrade — 30 November 2026

Source base: `6ae2ad9e4f54e345bc6c303deae05f7f6c8ae5f4` from the CGI public experience branch. This contains both the retrieved `4a634ca` source and the observed production `5644c953` customer repairs. The earlier checkout and its local visual work are preserved separately.

## Visitor experience

- Homepage leads with Life Intelligence and direct DayFlow, LearnPath and CareerStep workspace links.
- CGI artwork, dimensional journey symbols, navy/cyan/champagne materials, responsive spacing and readable typography extend across the homepage, Life, Products and the shared Markets/Plans/Company/Services styles.
- Navigation includes direct workspace access and mobile discovery. The footer provides product and company destinations.
- Both tab groups have independent keyboard navigation and selection state.
- Motion starts disabled. The main renderer stops while paused, outside the viewport, hidden or under reduced motion. Pausing preserves the displayed pose. Controls remain usable when WebGL is unavailable.
- Removed browser microphone, speech recognition and device-orientation features from the homepage.

No API, identity, billing, release flag or production domain configuration was changed. Existing product availability text, film acceptance boundaries, captions and transcripts remain present.

## Verification

- `npm test`: 91 tests passed.
- `npm run check`: public static release/privacy checks passed.
- `git diff --check`: passed.
- Browser review at 1440×1000 and 390×844.
- No horizontal overflow on `/`, `/life/`, `/products/`, `/markets/` or `/pricing/` at phone width.
- Browser verified independent tab groups, keyboard navigation, mobile menu, still initial artwork, and reduced-motion preference.
- Supplemental VM checks verified no-WebGL controls and renderer pause/resume/visibility behavior.

Preview locally with `npm run preview`, then open `http://127.0.0.1:4173/`. The preview serves static public files; authenticated customer API acceptance is a separate deployed check.

Canonical alias observed before staging: `adastra.global` → `dpl_4bejDSC1R7jrM3xDyBevpChzrTjY`. Stage this visual update without assigning production domains, as described in `RELEASE.md`.
