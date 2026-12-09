# Proposal

## Why

`select_article_to_post` drains `content_queue` by `PRIORITY`, then `row_number`, with one exception:
`const pool = personal.length ? personal : rotated.length ? rotated : queue`. Any row with
`ORIGIN=PERSONAL` is published before the priority band and before topic rotation, newest
`PUBLISHED_AT` first. The personal blog therefore never actually waits in the queue its row sits in
— it outranks a `VERY_HIGH` external story, and a queued personal backlog drains newest-first even
though every other row drains oldest-first within its band.

That exemption is not needed for the reason it was written. Its admission already bypasses the
category, host and global caps and the hook TTL (`admit_to_backlog`, `build_expire_rows`,
`build_cancel_rows` skip `PERSONAL`), so the row cannot be crowded out or retired before it is
published. The extra selection precedence only changes which already-queued row goes first.

## What Changes

- `select_article_to_post` drops the personal branch: `rotated = queue.filter(...)` over the whole
  `QUEUE` set, then `pool = rotated.length ? rotated : queue`. A personal row competes by `PRIORITY`,
  then `row_number`, and obeys topic rotation like every other row.
- The admission rules are unchanged: a personal entry is still taken before the pool quotas, past
  every cap, written `ORIGIN=PERSONAL`/`PRIORITY=VERY_HIGH`, and never expired or cancelled.
- The curator's sticky note and `docs/agent/n8n.md` stop saying the lane takes the newest personal
  row before rotation.

## Capabilities

### Modified Capabilities

- `post-feed`: the drain order is one order, shared by every `ORIGIN`.

## Non-goals

- No change to how a personal entry is fetched, judged, or admitted.
- No change to the caps, the TTL, or the one-week ceiling.
- No change to a hand-added (`ORIGIN=MANUAL`) row, which still has no judge score and competes on
  whatever `PRIORITY` the person wrote.

## Impact

- **`agents/n8n/workflows/linked_in_post_sharing.workflow.json`**: `select_article_to_post`, both
  graph copies.
- **`agents/n8n/workflows/content_feed_curator.workflow.json`**: the sticky note naming the old
  behaviour, both copies.
- **`docs/agent/n8n.md`**: the post-feed paragraph.
- Live apply needed for both workflows; ask first.
