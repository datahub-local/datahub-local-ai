# Tasks

## 1. One drain order

- [x] 1.1 `select_article_to_post` removes the `personal` pool branch: `queue` is filtered by topic
      rotation as one set and `pool = rotated.length ? rotated : queue`. Both graph copies.
- [x] 1.2 The curator's sticky note and `docs/agent/n8n.md` no longer claim a newest-first personal
      pick; the personal admission rules are stated as unchanged.

## 2. Offline gates

- [x] 2.1 No `test_code_nodes_parse.py` exists in this tree any more (the n8n test policy removed the
      script suite), so the edited node was parsed directly: `node --check` on the extracted `jsCode`
      inside an async wrapper, exit 0. Both graph copies agree.
- [x] 2.2 `python3 agents/n8n/scripts/tidy_workflow.py agents/n8n/workflows/linked_in_post_sharing.workflow.json agents/n8n/workflows/content_feed_curator.workflow.json`
      reports `0 node(s) off-layout` for both.
- [x] 2.3 `openspec validate queue-personal-rows-in-order` passes. A stub run of the node picks the
      external `VERY_HIGH` row (r3) over personal rows (r5, r10), picks r5 between two personal rows,
      falls back to the order when every topic is avoided, and sorts a blank `PRIORITY` after `LOW`.

## 3. Live apply

- [ ] 3.1 Apply `LinkedIn Post Sharing` and `Content Feed Curator` with
      `scripts/apply_workflow_changes.py --changes`, then re-read and diff both against the export.
- [ ] 3.2 Confirm one run picks by `PRIORITY` then `row_number` with a personal row present, and the
      log line names the rotated pool rather than "personal first".

## 4. Archive

- [ ] 4.1 `openspec archive queue-personal-rows-in-order` once the graphs are live and 2.1–2.3 pass.
