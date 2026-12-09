# Motion rules

Craft rules for an authored composition. They apply to every scene; they are not a
checklist to report back.

- **Nothing fully stops.** A still final frame is the biggest tell an authored clip
  has. End on an ambient idle — a slow breathe, drift or sheen — rather than a hold.
- **Keep one continuous camera move underneath the scene** and never let it decay to a
  stop; a move that eases to zero reads as frozen.
- **Stagger entrances at offsets shorter than the animations they offset**, so an
  arrival reads as one overlapping wave instead of a queue.
- **A connector follows its endpoints.** Draw an arrow only once both shapes it joins are
  on screen, with each head on the shape's edge: an arrow that arrives before its boxes
  points at nothing. Arrows that share a shape land at distinct points along its edge, and a
  head faces the way its line ends.
- **Compound a property only when it tells one story** — position and scale moving one
  object. Do not stack unrelated changes on an element for their own sake.
- **Overshoot belongs on transforms, never on a number.** A counter settles on its
  value; a scale pop may pass it. Keep overshoot rare and playful, not the default.
- **Build depth from planes with a real foreground occlusion** — something in front of
  something else — not from size alone.
- **Match the pacing to the content.** A calm idea moves slowly; a punchy one snaps.
  Read the brief for the tone.
- **Seed imperfection where a handmade feel is wanted**, with an index-derived offset —
  never a clock and never unseeded randomness.
- **The progress line is timeline-bound.** In a video or GIF, derive the fill's height from
  the master timeline's progress, so a seek to 15s shows 15s of fill. A CSS animation,
  interval or `Date.now()` drifts and breaks the deterministic render. It is on every frame
  and never fades.

## A still is read at rest

When the brief asks for a still, its final state is the artifact: compose it complete and let
nothing animate. An article page carries one moving visual, its lead image; every section
figure beside it is still, and its labels are read at the width it is rendered at.

On a one-page artifact these two rules apply to the content, and never to the text: the idle
breathe, drift or sheen keeps the content alive - arrows travelling, a graph tracing, a
mechanism cycling - while the words stay still and readable. A page whose content stops
moving is a still; a page whose text moves is unreadable.

## Prove it

`check` verifies motion only when the composition ships a sidecar, so ship one:
`index.motion.json` beside the composition, matching its basename. Assert the intent —
`appearsBy` that each subject is on screen when its scene needs it, `staysInFrame` that
it stays there, `keepsMoving` that no shot freezes — then run `check` once after lint is
clean and fix every finding before you report. With no sidecar the motion audit does not
run, and `check` passes a clip whose subjects never reach the screen.

`staysInFrame` reads a box from the moment the element is half-opaque, so an entrance
that travels in from off-canvas must still be under that opacity while it is outside the
canvas.

Never put `data-layout-allow-overflow` on an element that clips its children
(`overflow: hidden`): the hatch silences the clipping findings for everything inside it,
which is how content that never renders passes the gate. Mark the travelling element, or
put the hatch on a wrapper that does not clip.
