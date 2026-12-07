# EventsWatercolouring — Project Guide

Marketing site for Chris Wang's live event watercolour painting service
(chriswangstudio.com). React 18 + Vite 5 + Tailwind 3 + Framer Motion,
deployed as a static multi-page build to GitHub Pages.

## Commands

```
npm run dev       # Vite dev server
npm run build     # production build to dist/ (all three pages)
npm run preview   # serve the production build locally
npm run check:wash # every bloom field, against the paint it is made of (~30s)
```

There are no tests or linters — verify changes with `npm run build` plus a
visual pass (Playwright is available as a devDependency for screenshots).

`check:wash` is the one automated check, and it covers the one thing here that
fails silently: it renders every field through both CPU tiers and fails if they
disagree or if a pixel escapes the gamut §5.2 allows, then measures every
BloomField on the built pages and fails if yellow-green and rose would deposit
on the same pixel (anti-mud rule 1). Run it after touching a wash, a pigment, a
renderer or a section's layout. `-- --verbose` prints each shape it tried. It
finds a pre-installed Chromium on its own when Playwright's pinned build is
missing; `CHROMIUM_PATH` overrides. See the Watercolour Model section for why.

## Architecture

**Three static pages, one Vite build** (see `vite.config.js` rollup inputs):

- `/` — `index.html` → `src/main.jsx` → `src/App.jsx` (the homepage)
- `/faq/` — `faq/index.html` → `src/faq-main.jsx` → `src/pages/FaqPage.jsx`
- `/corporate/` — `corporate/index.html` → `src/corporate-main.jsx` → `src/pages/CorporatePage.jsx`

Each HTML entry carries its own SEO meta + a no-JS fallback. This is an MPA:
navigation between pages is a real page load (PageTransition's ink wipe hands
off across it via sessionStorage).

**Key directories:**

- `src/content.js` — ALL site copy lives here, one export per section.
  Chris's voice: plain, warm, Australian English, no em dashes.
- `src/lib/site.js` — shared constants: `SPRING`/`SPRING_SOFT` (the site-wide
  motion physics), `asset()`, `ENQUIRE_HREF`, `EMAIL`, Formspree config.
- `src/lib/watercolour.js` — the pigment/paper physics shared by the live
  washes: the palette as Kubelka-Munk pigments, and GLSL chunks for the paper
  height field, edge darkening, granulation and optical compositing. See the
  Watercolour Model section in the design guide before touching a wash.
- `src/components/` — one component per file. Homepage section order is set
  in `App.jsx`; the section comments there explain the narrative pacing.
- `src/hooks/useMediaQuery.js` — exports `useHeavyFx()`, the performance gate
  (see below).
- Business documents (contract, pricing models, copy notes, content plans)
  live in a separate private repository, not here — this repo is public and
  they were moved out of the old `docs/` directory. (They remain in git
  history before 2026-08.)
- `reference/` — design references and adapted third-party studies. Not part
  of the build. **`curtis-1997-computer-generated-watercolor.pdf` is the paper
  the whole wash system implements** — Curtis, Anderson, Seims, Fleischer and
  Salesin, *Computer-Generated Watercolor* (SIGGRAPH '97). Every § reference in
  this file and in `src/lib/watercolour.js` points into it. Read the relevant
  section before changing a wash; the effects are easy to implement in a way
  that is technically correct and visually invisible.

## Performance conventions

**Check that the fallback is actually the cheap one.** A tier is only a tier if
the lighter path costs less, and that is easy to get backwards: the wash's did.
Desktop drew it as one fixed half-resolution WebGL surface while phones drew the
"static fallback" — around 175 live gradients spread across layers thousands of
pixels tall, re-rastered tile by tile the whole way down the page — so the
weakest devices were running the most expensive rendering on the site. Measure
the fallback on the hardware it is for, not just the effect it replaces.

**An endless decorative loop belongs in CSS, never in a framer `animate`.** A
JS-driven loop writes inline style on the main thread every frame, and that
dirties the paint artifact — so Chromium re-runs paint and re-layerizes the
*whole document*, whatever the element is. On the homepage that measured 5.7ms
per frame over ~1,850 elements. The two 1px hero scroll-cue hairlines were
therefore setting the frame budget for every section on the page, and
`repeat: Infinity` meant they kept charging it with the hero 10,000px off
screen. As `@keyframes` the same pulse runs on the compositor for nothing, and
the reduced-motion safety net in `index.css` freezes it for free. Fireflies are
the pattern; reach for framer only when an animation has to start, stop or
interpolate on state. (The hairlines themselves later stopped pulsing
altogether: a loop that reports nothing is an unmotivated move however cheaply
it runs.)

The tell is cheap to check: watch attribute writes during a scroll
(`MutationObserver` on `style`, subtree) — on a healthy page nothing should
mutate at all while the finger moves.

Every expensive effect is tiered, and new effects must follow the same ladder:

1. **`useHeavyFx()`** (roomy fine-pointer devices, no Data Saver, ≥4GiB
   reported memory) gates parallax, WebGL washes, backdrop blur, cursor
   effects. Touch/low-end devices get a cheaper static equivalent — never
   nothing, never jank.
2. **`useReducedMotion()`** (Framer) zeroes translate/scale entrances and
   skips loops; `index.css` has a global reduced-motion safety net for CSS
   animations. The static tilt/washes may remain.
3. **WebGL** (`BloomCanvas`, `GrainCanvas` via `src/lib/webgl.js`) always has
   a CSS/SVG fallback (`WatercolourBloom`, `GrainOverlay`) and tears down via
   `WEBGL_lose_context`.

Images ship as `<picture>` webp + jpg/png pairs in `public/assets/`; anything
below the fold is `loading="lazy"`. Every painting on the page serves downscaled
WebP variants via `srcset` — after adding or replacing art, run
`npm run variants` to regenerate the variants and the manifest
(`src/lib/artVariants.json`) that `artSrcset()` in `lib/site.js` reads.

**A `sizes` attribute is a measurement, not a guess.** It is the one number that
decides which file a phone downloads and holds decoded, and it is wrong in both
directions by default. The gallery's was `(min-width: 768px) 25vw, 46vw` against
tiles that really render 43vw on a phone and 44vw at 768: over-declared on the
phone, which pushed all nine tiles up a variant, and *under*-declared at 768,
where the wall had been rendering visibly soft for want of 25vw vs 44vw. Read
the widths off the built page across breakpoints and write those down.

**The hero pair and the footer photo are preloaded, and the preload has to
resolve to the same file the element picks.** They sat outside the variant
system for a long time because a `<link rel="preload">` naming one exact URL
next to a `<source srcset>` makes the browser fetch both. `index.html` now
preloads with `imagesrcset`/`imagesizes` carrying the same candidates and the
same `sizes` as `Hero.jsx`, so there is one fetch — verified by counting
requests, not assumed. Three places have to agree: that preload, the component's
`*_SIZES`, and the list in `scripts/generate-image-variants.mjs`.

Watch decoded memory, not transfer size — it is the number that gets a Safari
tab purged, and a purged tab reloads and drops the visitor where they were.
A 1242px master costs ~9MB decoded however well it gzips.

## Working in this codebase

- Comments explain *why* an effect or value exists (often hard-won fixes —
  oscillating headers, mask clipping, gradient bleed). Read them before
  "simplifying" something that looks odd; keep the style when adding code.
- **The handwritten face (`font-mono`, Mynerve) labels things; it is never what
  you navigate or read with.** It is a cursive display face, and the site used
  to set the primary nav, the mobile dock, every button label and most of the
  card chrome in it at 0.5-0.66rem uppercase with 0.15-0.3em of tracking — a
  hard-to-read face at a hard-to-read size with two more legibility costs piled
  on. Anything a visitor has to read, press, or find their way with is now
  `font-body` (Manrope) at 15px or more: nav links, CTAs, form labels and chips,
  the jump nav, the planner's controls, the footer nav. Mynerve keeps the
  eyebrow/label voice, figcaptions and standalone numerals, at 0.8125rem and up.
  Body copy sits at 17px with 1.6 leading; 14px (`text-sm`) is not a body size
  here.
- **Guests, not artwork counts.** One painting holds one to four people, so a
  count of paintings is a unit only the painter thinks in — and the site used to
  quote three of them at once ("24 keepsakes", "8 an hour", "room for around 48
  guests"), which reads as three figures contradicting each other. Every promise
  leads with the number of GUESTS painted and explains itself with the painting
  count one rung down. Keep new copy on that side of it, and avoid "portrait",
  "illustration" and "piece" where "painting" says the same thing.
- `terracotta`/`rust`/`ochre` token names are legacy slots pointing at the
  pastel palette — do not rename them site-wide, and never introduce actual
  terracotta/brick tones (see below).
- Anchor ids (`#night`, `#work`, `#painter`, `#offerings`, `#enquiry`,
  `#faq`) are load-bearing: nav, footer, FAQ cross-links and the planner all
  point at them. `section[id]` gets `scroll-margin-top` from `index.css`.
- The enquiry form posts to Formspree with a fixed field set — if you change
  fields, keep the posted payload keys stable (see `EnquireForm.jsx`).

# Design System Guide

## Palette: Pastel Bloom

The site's colour scheme is drawn from a single reference photograph — a soft,
blurred pastel field. Its hue arc, in blending order:

**apricot → butter yellow → yellow-green (chartreuse glow) → pale periwinkle →
soft lilac → blush → candy rose → (wraps to apricot)**

Everything stays light and luminous. The yellow-green glow is a deliberate,
protected voice — do not lose it when adding or retuning washes, and the
yellows deliberately lean green (chartreuse), never toward gold or amber.
**Never introduce terracotta / brick / burnt-orange tones anywhere.** Token
names in code (`terracotta`, `rust`, `ochre`, …) are legacy slot names — their
values point at the pastel scheme's anchors (see `tailwind.config.js`).

**Deep *decorative* anchors are burgundy, not purple.** Where the palette needs
depth in the decorative layer — shadows, the dark "nightfall" grounds (`wine`),
label-gradient dark stops, bloom pairs — it reaches for burgundy/claret wine
tones (hue ≈ 335–345°), the chic counterpart to the chartreuse accent. **Body
and title text is the exception: `ink` (#352E30) is a near-neutral dark grey
with only an ever-so-slight burgundy lean (hue ≈ 343°)** — deliberately not the
old mauve/violet cast, and never a full wine. That one deep slot reads as a true
neutral slate first, warmth second, so the copy never looks purple or wine. The
light pastels (soft lilac, periwinkle, lavender washes) stay on the arc as-is.
Do not reintroduce deep violet/purple decorative anchors, and do not push the
ink text past its faint burgundy whisper toward actual burgundy/wine.

**Multi-hue "keepsake" swatches keep the full rainbow.** Sections that stand in
for a spread of real paintings (the NightPlanner thumbnail grid, gallery
tiles) deliberately cycle the *whole* pastel arc — warm apricot/orange included
— for a lowkey-rainbow feel. Don't collapse these to the deep anchors; the
warms belong there.

### Anti-mud rules for overlapping blooms/gradients

1. Blooms whose soft edges overlap must be neighbours on the arc above —
   never complements. Yellow-green may touch butter and periwinkle, never
   rose/blush directly (bridge with butter or a cream gap).
2. Keep overlap zones high-lightness; where 3+ blooms meet, lay a near-white
   cream radial (`rgba(255,252,242,…)`) on top so the centre glows instead of
   averaging to grey.
3. `CornerBloom` multiplies into the card ground — its `from`/`to` pair must
   be hue-adjacent (rose+lilac, apricot+butter, butter+yellow-green…).
4. `BloomCanvas.jsx`'s shader ramp is ordered along the arc so every
   interpolation segment blends neighbours; keep it that way.

Rule 1's green/rose half is no longer policed by eye: `check:wash` fails on
it. It had drifted twice without anyone seeing — the ambient wash's blossom sat
under the yellow-green on any section shorter than ~1.6x its width, and the
warm wash's yellow-green sat inside the rose's reach on desktop — because a
vw-sized wash's neighbours move as its section changes shape. That is also why
the check measures each field at the size it really renders rather than at one
assumed aspect. A wash held in a small box wants percentage sizes for the same
reason (`WASH_FOLDER` in `WatercolourBloom.jsx`): in a 560px folder every
vw-sized bloom reaches every other.

Documented exceptions (deliberate, per their in-code comments — do not
"fix" them, and do not use them as precedent for new work): the hero's
aurora orb (`Hero.jsx`) dissolves yellow-green through to blush inside one
composed orb, and two `CornerBloom` pairs skip a step on the arc
(`Packages.jsx` ochre→apricot, `CorporatePage.jsx` apricot→lime). All three
were art-directed against the built page.

## Watercolour Model

The washes are not stylised gradients. They follow Curtis, Anderson, Seims,
Fleischer and Salesin, *Computer-Generated Watercolor* (SIGGRAPH '97) — the
paper is in `reference/curtis-1997-computer-generated-watercolor.pdf` — which is
implemented in `src/lib/watercolour.js` and consumed by `BloomCanvas` and
`GrainCanvas`. Section numbers below are that paper's; the code carries the
same references, so read them before retuning a wash.

**Implementing an effect is not the same as making it visible.** The model can
be perfectly correct and still render as a plain gradient, and that failure is
silent — the maths runs, nothing looks wrong, and the wash is just a fade. It
has happened three times here. The edge-darkening rim once lifted thickness from
0.30 to 0.34, which emitted alphas of 0.068 and 0.077: two levels out of 255,
i.e. the paper's headline effect rendered as nothing across the entire site. And
γ was folded into granulation the wrong way round, making the smoothest paints
the grainiest. And the raster tier faded its stops to the `transparent` keyword,
which on a canvas is rgba(0,0,0,**0**) interpolated in *un*-premultiplied alpha,
so black leaked into every lobe on the way out and the four lifts — the one
thing on a field whose job is to hold paper OPEN — baked as grey discs.
**So: after changing anything here, print the emitted stops and look at the
numbers, then screenshot the page at 6-10x amplified deviation from paper.** If
you cannot see the effect in either, it is not there.

The third one is also the tell worth generalising, because it needs no eye at
all: **a wash that lands on a colour its own paint cannot mix is a compositing
bug, not a tuning one.** There is no black in the box — reaching `ink` takes
three transparent paints solved together — so a neutral grey darker than the
paper was outside the model's gamut, and that localises the fault to the
compositor before anything is measured. `npm run check:wash` is that argument
as a script: it renders every field through both CPU tiers and fails if they
disagree, or if any pixel escapes what §5.2 says the paint reaching it can
make. It runs in ten seconds; run it after touching a wash, a pigment or a
renderer.

**The palette is a set of paints, not a set of colours.** Each pigment in
`PIGMENTS` is specified the way §5.1 lets an artist specify one: `rw`, how a
unit-thickness glaze looks over white paper — which is exactly what the Pastel
Bloom hexes already were, so the art direction is preserved at that anchor —
plus `body` (how far its appearance over black sits off black; low = a
transparent staining paint) and `gran`, the granulation exponent γ borrowed
from the nearest paint in the paper's Figure 5. Add a pigment by naming those
three, never by hand-writing K/S — `kmCoefficients()` inverts them for you.

γ is load-bearing art direction, not trivia. Periwinkle carries French
Ultramarine's 0.91 and the roses carry quinacridone's 0.81, so those passages
break into paper tooth, while the yellow-green glow keeps Phthalo's 0.12 and
stays smooth and luminous. That is how real paint behaves and it protects the
chartreuse voice; don't flatten the spread.

**The effects the model gives us, and what would break them:**

1. *Edge darkening* (§4.3.3) — pigment dragged to the rim as a wash dries.
   The paper credits this for watercolour's luminosity, and it is the single
   thing that stops a wash reading as an airbrush. Both tiers have it: the
   static CSS via each bloom's rim stop, and the shader once per *wet patch*
   rather than per bloom — it pools each dry bloom's wetness (`wetFront()`)
   and lays the rim where the combined water runs out, so two washes laid into
   each other share one dried edge instead of crossing rims inside the overlap.
   Don't take the nearest bloom's distance instead: in an overlap that stays
   in the rim band along the line between the two centres, and draws a
   ruler-straight seam through the wash. The rim is heavier on the downhill
   side (`BEAD`): the sheet is tilted — it is why the contour warp shears — and
   a wash on a tilted sheet drains into a bead along its lower edge.
2. *Granulation* (§4.5) — deposition favours the sheet's hollows, at a rate
   set by the pigment's γ. It samples `paperHollows()`, deliberately coarser
   than the fibre-scale `paperHeight()` the grain overlay resolves: pigment
   pools between fibres, and sampling per-pixel gives digital speckle instead.
   γ has to scale the texture's *contrast*, not just its shape — normalising
   `(1 − h^γ)` alone inverts the ordering and makes the smoothest paints the
   grainiest. A one-off element rarely wants its own tooth at all: GrainCanvas
   already lays the shared sheet over the page, so what a lone wash is usually
   missing is coarse tonal *pooling*, not fine grain.
3. *Optical compositing* (§5.2) — glazes are composited with Kubelka-Munk, not
   alpha-blended. Thickening pigment then walks along its characteristic curve
   (the paper's Figure 6) rather than averaging toward grey, which is the same
   failure the anti-mud rules above guard against by hand.
4. *Flow striations* (§4.3, condition 4) — the paper's slope deflects the
   water. Resolve the slope onto the flow direction (`flowStreak()`); adding
   the raw gradient only jitters the wash isotropically and reads as noise.
5. *Backruns* (§4.6) — water creeping back into a wash that is drying but
   still damp pushes pigment ahead of it, leaving a paler pool with "severely
   darkened", branching edges: the cauliflower blooms the medium is known for.
   The canvas gives some dry washes one (`backrun()`, ~40%, only where the wash
   is big enough on screen to frill). Its front gain is *solved* so the pigment
   pushed out is the pigment deposited; retune one, re-solve the other. Keep
   the frill modest — it scales the distance, and pushed too far it opens pale
   specks outside the front that read as holes rather than water.
6. *Lost and found edges* — no real wash is one kind of edge all the way
   round. Each dry bloom on the canvas gets a soft (lost) side and a crisp
   (found) side from a per-bloom phase (`lostEdge()` in `watercolour.js`
   mirrors the shader): the lost side reaches `LOST_REACH` further, thinner,
   and the rim moves to the found side, conserving both. It is deliberately not
   tied to the slope — the bead along a wash's lower edge is its hardest edge,
   not a bled one. Taken from p5.brush's fill, which gives each polygon vertex
   its own bleed strength.
7. *Tide lines* — two faint drying fronts inside the rim (`tideLine()`), each
   a narrow ridge minus a shallow trough of the same area, so they gather
   pigment rather than add it. p5.brush gets these from twenty stacked
   translucent layers.
8. *Pooling* — a slow (~170px), mean-zero thickness modulation, about ±15%,
   so the inside of a wash is not one flat value; the coarse tonal pooling a
   lone wash was noted as missing (see 2).

Conserving pigment is not the same as conserving how heavy a wash looks:
thinner paint loses more to the dry-brush fringe. With 6-8 on, the page
measures about 6% lighter than with them off — inside "stay light", but
measure (frozen `u_time`, the same scroll positions, against the same branch
with the effects zeroed) before raising any of them.

**Centre noise on its measured mean.** `FBM_MEAN` (0.4379) is subtracted
wherever the shader wants a displacement or modulation that averages to
nothing — the contour warp, the backrun frill, the tide-line wander, the
pooling. It once read 0.2179, taken from one viewport, which at the warp's
900px wavelength holds fewer than two noise cells; once the sheet moved to page
pixels the warp averaged over the whole page and slid every canvas wash ~150px
from its spec. Measure a mean over thousands of cells, on the GPU.

**One sheet.** `paperHeight()` is sampled in CSS pixels by every layer that
uses it, so the tooth holds a fixed physical size and the wash granulates into
the same hollows the grain overlay darkens. Sample it in device pixels and the
texture gets finer on retina, which is sensor noise, not paper. And sample it
in *page* pixels (`pageSheet()`), because the paper is under the paint, not on
the glass: both canvases are fixed to the viewport, and while they sampled it
in viewport pixels every scroll slid the wash across a paper that stayed put —
its granulation stayed behind and its warped outline re-formed as it moved.
GrainCanvas follows the page wherever the live wash runs and stays put on the
light tier (no per-scroll work on a phone). The shared `hash()` wraps to a
1024-cell lattice so page-height coordinates keep their precision.

### Where blooms live

Every bloom field is declared once, as data, through `BloomField`:

```jsx
<BloomField blooms={[{ pigment: 'apricot', x: 0.28, at: [0.14, 0.22], size: [0.42, 0.36] }]} />
```

That one spec drives two renderings. `fieldCss()` writes CSS for it, and
`BloomCanvas` — one fixed full-viewport WebGL layer — paints the same blooms
optically where the device can afford it, handing over via `data-live-blooms`.

The canvas has 24 bloom slots and culls blooms that cannot reach the viewport
before handing them out. It once filled them in field order, and two tall
fields on screen together (16 blooms each, most thousands of pixels away)
overflowed and silently dropped the tail of the second — and since that field's
CSS is faded out under the canvas, those washes vanished. It also *dries*: the
wash breathes for its first seconds, eases to a stop, and from then on draws
only when the page scrolls, resizes or gains a field (`onBloomFieldsChange`),
never on a loop.
Both read `fieldLobes()`, which is where a field's blooms actually become the
lobes anything downstream draws; add a consumer there rather than re-deriving
the geometry beside it.

**Off the heavy tier the CSS wash is cached as a bitmap.** `fieldCss` emits
around 44 gradients per field, and the browser re-evaluates that whole stack for
every tile it rasters on the way down a section thousands of pixels tall — which
made the phones the CSS tier exists to serve pay roughly eight times what the
same wash costs once it is resolved a single time (`lib/washRaster.js` paints
the lobes into a PNG and hands it back as the same `background-image`). It is
the identical paint from the identical list, so this is a change of *when* the
wash is resolved, not of what it looks like.

Two things about it are load-bearing. It stays a **background image** rather than
a `<canvas>` in the tree: a canvas element is composited, and seven of them
behind the page promoted every ancestor and overlapping section with them, taking
the layer tree from 18 layers/59MB to 45/173MB — trading raster for that much
texture memory is the same stall arriving by another route. And it is **only** the
tier that does not run `BloomCanvas`, because where the live wash is up these
layers are already faded out and rasterising them would be work for something
nobody sees.

**The canvas is the point.** CSS alpha-blends overlapping washes, which averages
colour toward grey; that is the mud the anti-mud rules above police by hand. On
the canvas an overlap is one layer holding several pigments, K and S weighted by
relative thickness and the thicknesses summed exactly as §5.2 prescribes, so
crossing washes deepen along their own curves instead. It also removes the
banding CSS colour stops produce, and granulates into the shared paper.

**`canvas={false}` when the canvas structurally can't follow.** It is one layer
at one z-index painting one viewport, so it cannot serve a field that an
ancestor masks, that clips to a rounded folder, that blends, or that stacks over
a photograph — the wash would escape the shape it is meant to live in. Those
fields (the masked section washes, EveningTimeline's folder, Footer over its
photo, the hero orb behind its blur) stay on CSS and still get the model, just
through `fieldCss` rather than optically. Element-scoped blooms — `CornerBloom`
over gallery art, the enquiry seal, the lightbox glow — are the same story.

Only fields the canvas actually paints hand over: the fade rule in `index.css`
is scoped to `[data-bloom-field='canvas']`, because hiding an opted-out field
would simply delete its wash.

**Two spec shapes.** `size: [fx, fy]` is a percentage ellipse, fractions of the
element. `sizeVw: N` is a circle of radius N vw — use it behind sections that
run many viewport-heights tall, where a two-axis percentage resolves against
width and height independently and stretches every wash into a sliver.

**`lift`** is unpainted paper held open, not paint: the near-white cores that
keep the busiest overlaps luminous. It subtracts thickness on the canvas
(§4.5's desorption) and stays a cream radial in CSS. It never enters the K/S mix.

**Neither tier draws the ellipse it is specified as.** §4.3's wet-area mask is
wherever the water actually reached, and a clean ellipse is the one outline that
never is, so both renderings break it — by different means, because a per-pixel
warp has no CSS spelling:

- *Canvas.* One domain warp, sampled on the sheet in CSS pixels like everything
  else and applied to the whole lookup, so every isoline meanders and the dried
  rim runs along the edge it belongs to. Sampling it in each bloom's own frame
  instead is the tempting mistake: it gives every wash the same *number* of
  wobbles, so a viewport-wide field shows a few degrees of a smooth arc and
  still reads as an ellipse. A wash's edge roughness is a physical distance the
  paper sets, not a fraction of the wash.
- *CSS.* Each bloom is laid down as a body plus two broad, close-in satellites
  at different angles. `MAIN_X` is solved, not chosen, so thickness × area is
  conserved and the wash keeps its load. Keep the satellites large and near: a
  small one set far out crosses the body's rim at a steep angle and the two
  dried edges cut a visible lens. It stops at three lobes because `body::before`
  paints on every device including the no-JS fallback.

**What makes an outline read as loose is concavity, not travel.** Both tiers
were tuned twice before this landed, because a wash that only undulates is a
pebble however far its edge strays — the eye reads the convex hull. On the
canvas that means the lever is the warp's *wavelength*: at 1400px the boundary
measured 5% concave, and shortening it to 760 took that to 25% on less travel.
In CSS it means a body plus one satellite is not enough, since a pear is still
convex; the notch between two satellites is the whole point. Measure concavity
when retuning either — deviation from the ellipse is the wrong number to watch.

**The canvas warp has to shear, not just wobble.** Its two components are drawn
from the same noise on swapped coordinates (`p` and `p.yx`), which correlates
them, and a correlated warp is locally a shear — the thing that actually
stretches a disc into a loose form. Drawing them from two far-apart offsets
instead gives an isotropic warp, and an isotropic warp mostly rounds a disc off
into a slightly wobbly disc; that was tried at the same gain and at a higher one,
and both came back visibly rounder. The coherent lean it produces across the page
is the behaviour, not an artefact: §4.3's velocity field has a direction, because
the sheet is tilted and the water runs.

The warp's other bound is fold-over — where its gradient reaches 1 the lookup
doubles back and the wash pinches rather than meandering.

That CSS tier is not only the low-end fallback — `EveningLight`'s scroll-driven
crossfade is `fieldCss` too and renders over the canvas everywhere, so it is the
most prominent wash on the page. Loosening only the canvas leaves the one a
visitor actually looks at an ellipse.

### Authoring a bloom as paint

Don't hand-write `radial-gradient(… rgba(r,g,b,a), transparent NN%)` for a new
bloom. Call `bloom()` from `lib/watercolour.js`: name the pigment and how thick
the wash is, and it returns the stops the KM model says that paint produces as
it thins — hue and saturation drifting along Figure 6's curve rather than one
fixed colour fading in alpha. `size`/`at`/`extent` pass the geometry straight
through, so converting an existing bloom changes only its colour.

Two things to get right:

- **`wetness`.** `dry` (default) is wet-on-dry — a wash on paper, so it carries
  the edge-darkened rim. `wet` is wet-in-wet, which §2.2 describes as spreading
  freely into soft feathery shapes: no pinned contact line, so no rim. The hero
  orb is `wet`; forcing the rim there pulled pigment out of the centre and
  visibly shifted an art-directed accent (and the 26px blur would have eaten
  the rim anyway).
- **Solve `x`, don't guess it.** Pick the thickness that reproduces the
  area-weighted load of whatever it replaces, so a conversion is a change of
  model and not a change of weight.

### Darks are mixed, not bought

There is no black pigment. `INK_WASH` is a dark mixed from three transparent
paints — burgundy, olive, ultramarine — solved by `separate()` to land on `ink`
(#352E30) at full thickness. Two pigments aren't enough: burgundy and
ultramarine alone leave blue unabsorbed and land on a violet the palette rules
out, so the third is what pulls the mix back to neutral.

`EmphasisBrush` in `SplitText.jsx` paints it through `stackStops()` — which
composites the whole stack with KM at every step of the profile. It is
available to any heading via SplitText's `emphasisStroke`, but nothing on the
site currently asks for it: the hero's "painted" was the one caller, and that
word is now drawn as an outline instead (`emphasisOutline` → `.emph-outline` +
the `#hand-outline` filter), because in a hero that already carries a bloom
field, the aurora orb, two tilted cards, sparkles and two scroll cues, the
first line a stranger reads was the busiest thing on it. Keep the wash working
— it is the reference implementation of the mix, and `check:wash` covers it. Don't lay the three constituents down as three
overlapping CSS blooms instead: those alpha-blend, and burgundy over ultramarine
averages to exactly the violet the mix exists to avoid.

That wash replaced a scanned brush stroke, and the reason is worth keeping. A
scan of real watercolour already contains the physics — its own edge darkening,
granulation and dry-brush — so running the model's synthetic versions over the
top doesn't add watercolour, it flattens the real thing into a slab. Simulate
the effects when you're generating a wash; leave them alone when you've
photographed one.

### Strokes are painted too

`Underline` used to stroke its six squiggles at one SVG width, which is a
marker, not a brush. Each is now filled as a brushstroke outline
(`brushOutline()` in `lib/brushStroke.js`): p5.brush's pressure bell — a long
landing, a plateau, a quick lift to a point — with the two edges wandering a
little independently. The fill has no `pathLength` to draw on with, so the
centreline still animates as a mask over it; same timing, same hover-erase.
The outlines are built once per squiggle, the first time a phrase picks it.

`PIGMENTS` is the paint box; `ARC` is the ordered subset the live wash
interpolates along. Accents that sit off the arc — the client's swatch sheet
(seafoam, lavender, lemonlime, blossom) — belong in the box but not the arc.
Add a pigment when separation can't reach a colour: `separate()` implements
§6.2's colour search and will tell you how far off the palette a target is.
It left the orb's seafoam and lavender 12-19/255 adrift, which is what said
they were paints in their own right rather than mixtures.

**Weight is set by thickness alone.** In `BloomCanvas` the wash's visual load
comes from `X_BASE`/`X_EDGE`; `ALPHA_GAIN` only buys gamut headroom for the
colour/coverage split and cancels out of the composite. When retuning, measure
— the wash sits around 1.3x the mean deviation-from-paper of the pre-model
gradient, and it should stay light. Likewise the static CSS rims were solved to
preserve each bloom's area-weighted alpha exactly: a wash redistributes its
pigment, it never adds any.

## Shadow Palette: No Grey Shadows

**Critical Rule: Never use grey, black, or neutral shadows. All shadows must use tinted, editorial colours from the site's palette.**

### Why
Grey/black shadows break the editorial feel and read as dead pixels against the tinted pastel palette.

### Approved Shadow Colours

All shadows must use these RGBA values (or derived variants at +15% vibrancy):

| Colour | Use Case | RGBA |
|--------|----------|------|
| **Burgundy** (deep) | Primary lift shadows, cards, general elevation | `rgba(126,40,72,0.30)` |
| **Claret Rose** | Strong shadows, aurora button glows | `rgba(150,56,90,0.52)` |
| **Deep Ink** | Deep shadows on overlays, keepsake cards, timeline markers | `rgba(78,38,57,0.58)` |
| **Ink** | Paper shadows, subtle depth | `rgba(78,38,57,0.21)` |
| **Burgundy** | Accent shadows (form elements, special cases) | `rgba(126,40,72,0.25)` |

Note: these are literal RGBA values, NOT token names. In particular the
`rust` *token* resolves to a deep olive (`--rgb-rust`, a Lemon Lime
hover/dark-ground colour) — writing `shadow-rust` does not give you Claret
Rose. Always spell shadows out as arbitrary values from this table.

**Glows are not shadows.** Light-emitting box-shadows (the firefly motes'
warm glow in `Fireflies.jsx`, the lightbox's inset blush/periwinkle glaze in
`SelectedWork.jsx`) may use luminous palette colours — the no-grey rule
governs *darkening* shadows.

### Component Shadow Reference

**Hero Cards** (primary & accent):
```
shadow-[0_28px_52px_-18px_rgba(126,40,72,0.30),0_6px_16px_-6px_rgba(126,40,72,0.12)]
```

**Timeline Markers**:
```
shadow-[0_2px_12px_rgba(78,38,57,0.55)]  /* Primary marker */
shadow-[0_2px_12px_rgba(78,38,57,0.42)]  /* Numbered dots */
```

**Gallery/Lightbox Images**:
```
shadow-[0_28px_60px_-10px_rgba(126,40,72,0.65)]  /* Strong burgundy for modal */
```

**Package Cards**:
```
shadow-[0_24px_50px_-20px_rgba(126,40,72,0.32)]  /* Primary shadow */
shadow-[0_24px_50px_-20px_rgba(126,40,72,0.25)]  /* Secondary shadow */
```

**Keepsake Cards** (What You Keep):
```
shadow-[0_10px_30px_-18px_rgba(78,38,57,0.58)]
```

**Enquire Form**:
```
drop-shadow(0 18px 38px rgba(78,38,57,0.21))     /* Paper drop shadow */
drop-shadow(0 2.5px 3px rgba(126,40,72,0.25))    /* Accent shadow */
```

### Adding New Shadows

When adding shadows to new components:

1. **Pick a base colour** from the approved list above
2. **Match the site's aesthetic**: Use burgundy or claret rose for most cases
3. **Adjust opacity as needed**, but keep RGB values within the palette
4. **Test on dark backgrounds** (like the dusk timeline and footer) to ensure visibility
5. **Never use**: `rgba(0,0,0,...)`, `rgba(128,128,128,...)`, or any neutral greys

### Vibrancy Guidelines

- **+15% increase** for enhanced visual impact (standard for hover/active states)
- **-15% decrease** for subtle background shadows
- Formula: Multiply both RGB and alpha by the percentage (e.g., `0.30 * 1.15 ≈ 0.35`)

### Finding Shadows

Shadows now live in ~20 files (every card, folder, pill and page family).
Do not rely on a hand-kept list — audit with:

```
grep -rE 'box-shadow|shadow-\[|drop-shadow' src/
```

### Design Philosophy

Shadows in this project serve **editorial depth**, not functional elevation. Every shadow should feel like it belongs in a high-end watercolour or arts publication—warm, organic, and intentional. The tinted tones make elements feel like they're painted on paper rather than floating on glass.

## Models (every repository)

Sessions run on Sonnet as the main model (`/model sonnet`), with Opus as the advisor (`/advisor opus`) and subagents on Haiku. `.claude/settings.json` sets all three (`model`, `advisorModel`, and `CLAUDE_CODE_SUBAGENT_MODEL` under `env`), so a new session starts that way.

| Model | Use it for |
|---|---|
| Opus, as advisor | Planning a piece of work, a recurring error, and checking the work before it is handed over |
| Sonnet, the main model | Writing and editing files, building documents and workbooks, running the builders and checks |
| Haiku, in subagents | Searching files, reading web pages and documents, gathering material |

- Consult the advisor before starting anything with more than a few steps, when the same error comes back, and before handing work over.
- Give a subagent a narrow job (find, read, list) and keep the judgement and the writing in the main session.
- A `/model` choice in a session overrides the setting for that session only. The advisor needs a recent Claude Code version and isn't available on every provider; if `/status` shows it off, carry on with Sonnet and ask Opus by switching with `/model opus` for the planning or review step, then back.
