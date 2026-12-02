# Public website upgrade — 30 November 2026

Source base: `6ae2ad9e4f54e345bc6c303deae05f7f6c8ae5f4` from the CGI public experience branch. This contains both the retrieved `4a634ca` source and the observed production `5644c953` customer repairs. The earlier checkout and its local visual work are preserved separately.

## Visitor experience

- Homepage leads with Life Intelligence and direct DayFlow, LearnPath and CareerStep workspace links.
- CGI artwork, dimensional journey symbols, navy/cyan/champagne materials, responsive spacing and readable typography extend across the homepage, Life, Products and the shared Markets/Plans/Company/Services styles.
- Navigation includes direct workspace access and mobile discovery. The footer provides product and company destinations.
- Both tab groups have independent keyboard navigation and selection state.
- Motion starts disabled. The main renderer stops while paused, outside the viewport, hidden or under reduced motion. Pausing preserves the displayed pose. Controls remain usable when WebGL is unavailable.
- Removed browser microphone, speech recognition and device-orientation features from the homepage.

### Cinematic graphics baseline

- Benchmarked the current DJI homepage and flagship product storytelling, then applied its editorial discipline rather than copying its brand: one dominant subject, short benefit-led copy, two primary actions, generous negative space and staged visual pacing.
- Reframed the homepage hero around one sharply lit Astra Lumen object. Desktop, tablet and portrait crops use dedicated JPEG derivatives under 300 KB each instead of shipping the original 2 MB PNG to every viewport.
- Removed the mismatched hero video swap. Optional motion now adds restrained art drift, while the two film previews use stills that match their actual footage.
- Rebuilt the DayFlow, LearnPath and CareerStep cards as three distinct material studies with authored lighting, contact shadows and route-safe CSS graphics.
- Upgraded the shared Canvas2D CGI study to a deterministic glass/metal core, depth-sensitive network, sparse star field and front/back orbital occlusion. The renderer retains its 240-point budget, 30 fps ceiling, 1.5 DPR cap, 12-second timeout and explicit opt-in.
- Replaced the final dense neural-horizon still with the quieter film-matched Earth horizon so the page closes on a coherent cinematic scene.
- Reduced-motion now disables and accurately labels the homepage motion control; it cannot be synthetically activated while the preference is active.

No API, identity, billing, release flag or production domain configuration was changed. Existing product availability text, film acceptance boundaries, captions and transcripts remain present.

## Verification

- `npm test`: 97 tests passed.
- `npm run check`: public static release/privacy checks passed.
- `git diff --check`: passed.
- Browser review at 1440×1000 and 390×844.
- No horizontal overflow on `/`, `/life/`, `/products/`, `/markets/` or `/pricing/` at phone width.
- Browser verified independent tab groups, keyboard navigation, mobile menu, still initial artwork, and reduced-motion preference.
- Supplemental VM checks verified no-WebGL controls and renderer pause/resume/visibility behavior.

Preview locally with `npm run preview`, then open `http://127.0.0.1:4173/`. The preview serves static public files; authenticated customer API acceptance is a separate deployed check.

Canonical alias observed before staging: `adastra.global` → `dpl_4bejDSC1R7jrM3xDyBevpChzrTjY`. Stage this visual update without assigning production domains, as described in `RELEASE.md`.
