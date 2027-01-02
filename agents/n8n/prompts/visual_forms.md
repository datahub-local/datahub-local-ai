The form is the composition shape of an authored visual. One is chosen per request:
the hook's default, or another when the content clearly needs it. `auto` pins nothing
and lets the author choose from this list. Build the definition, not the name.

`story` is the only sequence: every other form is one frame, animated in place.

On a blog page a frame is a figure the reader passes, not a slide they sit through: no
title bar, no part numbers, no viewfinder corners, no footer strip, and type sized for the
column width it is read at.

## Choosing the form

Choose from the post's argument, not the article's topic. The hook's `visual` is the
fallback; a row that pins a form wins.

- a sequence, a mechanism or a failure over time → `story`
- a structure: components and the connections between them → `diagram`
- a measured comparison → `chart`; one measured value → `data`
- one claim → `poster`
- a change over time → `timeline`
- code, config or a diff → `code`
- a screen, a scroll or a cursor → `ui`
- the source's own words → `quote`
- something we ship → `launch`
- a drawing that explains itself → `sketch`

Pick the form from the argument, not from the presence of numbers: figures that
support a claim ride inside the claim's form, so a post arguing one judgment is
`story` or `poster` even when its evidence is measured.

- `diagram`: make the structure or flow explicit - labelled nodes, boxes and arrows laid out so the path reads at a glance. On a page it carries at most 25 words besides labels and the Source; a comparison that needs more is the post's table, not a figure.
- `story`: tell it as a sequence in time - scenes that follow one another (cause, escalation, resolution), not one frame.
- `data`: make the numbers the message - the measured value is the subject, shown as a figure or a comparison that settles on it. A post that argues a claim is not a `data` video even when its evidence is numbers.
- `chart`: plot the series - axes, a scale and a trend or comparison read off the picture, not one figure.
- `code`: show the code - a snippet, a config, a diff or a terminal window, type-led, with the line that matters marked.
- `timeline`: place the events on a time axis - what happened, in order, and the gaps between them.
- `quote`: give the source its own words - one sentence, attributed, and nothing of ours.
- `poster`: one page carrying the post's whole argument - a headline, up to three labels or figures and the Source, in one type-led card; not a one-number card. It is one scene, not a still: animate its own content for the whole length - arrows that flow, a graph that draws, a mechanism that cycles - while the text stays still. A sheen over a static card is not an animated poster.
- `ui`: show the interface - a screen, a scroll or a cursor, with callouts on what changed.
- `manga`: draw it as comic panels - one heavy-bordered ink panel per subject, halftone tone and speed lines behind it, a shouted sfx word, each panel slamming in on its own beat.
- `retro`: draw it as a 16-bit console screen - chunky pixel art on a coarse grid, a small palette, hard-edged HUD frames and bitmap lettering, each subject snapping in on its own beat.
- `launch`: announce a thing we ship - one brand lockup, one status badge, a headline with its supporting line, the feature set as a few short chips, a window of the product's own interface with the working part accented, and one call to action.
- `tiles`: fill the frame edge to edge with a named generative tiling - a Truchet tiling (quarter-arc tiles), a zellige interlace, a labyrinth - recognisable as the thing it is named and reading as one continuous drawing rather than repeated separate motifs, orientation and tone set by a seeded walk, under a technical HUD frame that names the pattern and its seed, sits outside the field and keeps the frame's outer edge clear.
- `sketch`: draw it as a sketched diagram - labelled boxes, arrows and connectors on a wobbly ink stroke whose wobble is a seeded, index-derived offset rather than a random one, the strokes drawing themselves on in reading order and settling into a drawing that stays legible, with no shading, gradient or photographic fill and one slow camera drift to the end.
- `og_image`: make a link-preview card for an article - the caller's article title, not the take, as the only headline, centred on the canvas and sized to fill the frame, at most one supporting line, and one small line carrying the caller's article URL or blog domain the brief supplies; at most 3 text blocks and 20 words in all (the total includes the title); legible at 600 px wide at 1200x630; no Source line, no date, no footer, no chips, and no headline other than the caller's article title. It is the article's link-preview card only, never its lead, hero or main body picture.
