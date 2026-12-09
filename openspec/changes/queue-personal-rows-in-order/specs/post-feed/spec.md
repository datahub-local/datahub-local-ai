# post-feed delta

## ADDED Requirements

### Requirement: One drain order for every source kind

The queue SHALL be drained by a single order — `PRIORITY`, then `row_number` — over every row whose
status is `QUEUE`, whatever its `ORIGIN`. A source kind SHALL NOT be lifted ahead of that order, and
a row SHALL NOT be served newest-first because of the kind that admitted it. Topic rotation SHALL
apply to every kind, and a run whose whole queue is on the avoided topic SHALL still publish the
first row of the order rather than nothing.

The personal blog SHALL keep the admission rules that already protect it — taken before the pool
quotas, past the category, host and global caps, and exempt from the hook TTL and the one-week
ceiling — so its row waits for a slot instead of being crowded out. Those rules SHALL NOT imply a
selection precedence.

#### Scenario: A personal row and an external row are queued

- **WHEN** a `PERSONAL` row and an external row are both `QUEUE`
- **THEN** the row with the better `PRIORITY` is published, and `row_number` breaks a tie
- **AND** the personal row's admission exemptions are unchanged

#### Scenario: Two personal rows are queued

- **WHEN** two personal rows are `QUEUE` with no external row ahead of them
- **THEN** the lower `row_number` is published first
- **AND** the newer post is not preferred

#### Scenario: The avoided topic covers the queue

- **WHEN** every `QUEUE` row's topic was just published
- **THEN** the first row of the order is published anyway
- **AND** rotation is not the reason the slot goes empty

#### Scenario: A hand-added row is in the queue

- **WHEN** a row was placed by a person and carries no judge score
- **THEN** it competes on its written `PRIORITY` and `row_number` like any other row
- **AND** a blank `PRIORITY` sorts below `LOW`, because nothing has scored or ranked it
