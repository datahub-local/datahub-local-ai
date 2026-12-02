# Review flow

Three surfaces, one reviewer. The writer states the take; the post is read blind before the
take is trusted; the studio builds the title and the close from it; a cold reader checks the
plan before a render is paid for and the render before a person is asked to approve it. The
writer's article lane uses the same reader on the draft, where aspects already run.

## The short version

```mermaid
flowchart TD
    W["writer agent: draft<br/>hook, form, take"] --> A{"A · post reader"}
    A -->|"fail: redraft"| W
    A -->|"pass"| P[("post + take")]
    P --> U1{"USER · post text"}
    U1 -->|"reject + feedback"| W
    U1 -->|"approve"| S["studio agent: plan"]
    S --> B{"B · plan review"}
    B -->|"fail: revise"| S
    B -->|"pass"| R["render"]
    R --> C{"C · stills review"}
    C -->|"fail: fix + re-render"| R
    C -->|"pass"| U2{"USER · visual"}
    U2 -->|"reject + feedback"| R
    U2 -->|"approve"| PUB["publish"]
```

A, B and C are the cold reader; the existing craft critic runs beside each one. The user
approves the post text after A, before the studio is called, and approves the visual after C.
A rejection at either gate goes back to the agent with feedback.

## The studio

```mermaid
flowchart TD
    subgraph Post["Post lane"]
        W["writer: post draft"] --> T1["answers &lt;hook&gt;, &lt;form&gt;, &lt;take&gt;"]
        T1 --> PV["post review<br/>reader recall: post only → compare to take"]
        PV -->|"fail: findings to the retry"| W
        PV -->|"pass"| R1[("content_queue: TAKE, AUDIENCE, READER_ROLE")]
    end

    R1 --> U1{"USER approves<br/>the post text"}
    U1 -->|"reject: retry with feedback"| W
    U1 -->|"approve"| N["normalize_input<br/>validate level; blank = MEDIUM"]
    N --> O{"form options?<br/>add-visual-form-plan-options"}
    O -->|"pinned or off"| P["composer plan<br/>take = TAKE or its own"]
    O -->|"on"| O1["2-3 forms + focus"]
    O1 --> O2["form critic + card"]
    O2 --> P

    P --> PC["craft plan critic<br/>plan vs post, take, person"]
    P --> PR["reader recall<br/>plan lines only"]
    PR --> PRC["reader compare<br/>recall + take + person"]
    PC --> PM{"both approve?"}
    PRC --> PM
    PM -->|"no, revision left"| PF["plan revision<br/>union of findings"]
    PF --> P
    PM -->|"no, exhausted"| H1["NEEDS_REVIEW<br/>plan findings named"]

    PM -->|"yes"| A["execute_author<br/>render in the session"]
    A --> S["stills + check + signals + contact sheet"]

    S --> CC["craft still critic<br/>stills + brief + plan"]
    S --> RR["reader recall<br/>stills only"]
    RR --> RC["reader compare<br/>recall + take + person<br/>text only"]

    CC --> L1[("craft ledger<br/>3 turns")]
    RC --> L2[("reader ledger<br/>3 turns, up to 5")]
    L1 --> ANY{"fresh finding on either<br/>within its bound?"}
    L2 --> ANY
    ANY -->|"yes"| F["one correction turn<br/>union, severity order"]
    F --> A
    ANY -->|"no"| AP["asset record<br/>profile, recall, comparison, open findings"]
    AP --> H["Slack approval<br/>what the writer meant / what the reader got"]
```

The plan gate is text-only and cheap: one plan, two critics, one revision. The render loop
is the expensive half: both critics read the same render, and a correction turn carries both
sets of findings, so a round usually costs one render, not two.

## The writer

```mermaid
flowchart TD
    D["draft<br/>one authoring turn"] --> G["drafting gate"]
    G -->|"fail"| D
    G -->|"pass"| H["human review"]

    D -.->|"on demand: aspect lane"| AS["aspects: structure, clarity, flow,<br/>reader"]
    AS --> RB["reader recall<br/>title + body only"]
    RB --> RC["reader compare<br/>recall + entry brief"]
    RC --> IM["improve<br/>applies the findings"]
    IM --> CK{"fresh finding<br/>and turns < 3?"}
    CK -->|"yes"| AS
    CK -->|"no"| H
```

The automatic lane is the solid path: one draft, one gate, a person. The reader aspect is
the dashed path: it runs where aspects already run, and its findings are applied by the
improvement turn, bounded at three. It does not add a turn to the automatic lane.

## Where it lives

The reader is not a new service, workflow, table, bucket or model. It is a turn pair inside
the two things that already review:

| Surface | The two turns run in | The result rides on | A person sees it in |
|---|---|---|---|
| Post text | the writer adapter's `review` task: a recall call and a review call, both in a fresh session on the reviewer seat, the directives passed as data | `post.reader` on the review answer | the retry feedback; the post approval if we later surface it |
| Article draft | the writer adapter's `aspects` task, the `reader` entry, in a fresh session on the reviewer seat | the aspect's answer, recorded on the draft | the improvement turn and the draft's review record |
| Plan | `visual_studio`: the plan recall node, then the compare node, both stateless calls | the plan item / asset record | the plan gate's findings |
| Stills | `visual_studio`: the still recall node, then the compare node, both stateless calls | `READER_*` on the asset record | `check_animation_result` and the Slack approval |

The two prompts are files: `agents/n8n/prompts/visual_review_reader_recall.md` and
`visual_review_reader_compare.md` for the studio, `linkedin_post_reader_recall.md` and the
review prompt for a post, `article_aspect_reader.md` for a draft. The recall and the
comparison travel with the artifact; nothing is written to a new place.

When a loop ends with findings open, the review leaves through the existing exit: the asset
is marked for human review and the approval names the findings. It does not leave as a
silent pass and it does not leave as an auto-approval.

## Who sees what

| Turn | Sees | Does not see |
|---|---|---|
| Post recall | the post text, the profile | URL, article, topic, description, hook, directives, feedback |
| Post review | the post, the recall, the take, the resolved directives and rules, the profile | the drafting transcript |
| Plan recall | the plan's scene lines in play order, the close, the profile | brief, post, take, subject/question/arc, person's feedback |
| Plan compare | that recall, the take, the person's requirements | the stills |
| Render recall | the stills, the profile | brief, plan, post, take, person's feedback |
| Render compare | that recall, the take, the profile, the person's requirements | the stills (text-only) |
| Craft critic | stills, brief, plan, person's feedback | — (unchanged) |

The recall is the script test: the lines alone, in order, either state the argument or they
do not. The comparison is where "what I understood" meets "what you meant".

None of the review turns shares the authoring session. In the studio both turns are stateless
calls; in the writer adapter the reader's two turns — and the post's whole review — run in a
fresh session on the reviewer seat. The post's drafting and retry turns stay in the post
session; the article's improvement and the studio's correction are the turns that return to
the session that owns the artifact.

## Budgets

| Loop | Bound | What it spends | Ends with |
|---|---|---|---|
| Post review | the post lane's existing attempt bound | one text recall and one review per attempt | a pass, or a retry carrying the recall's findings |
| Plan revision | 2 attempts (round 0 and 1) | one text plan | approved plan, or `NEEDS_REVIEW` with the plan findings |
| Craft render | 3 turns | one render per turn | pass, or open findings named at approval |
| Reader render | 3 turns (settable 1–5) | one render per turn, shared with craft | pass, or open findings named at approval |
| Writer improvement | 3 turns | one text edit per turn | pass, or findings named at human review |

A finding seen twice stops spending turns, an unreadable answer is not a pass, and severity 3
never starts a turn. Reaching any bound ends the loop with the findings recorded — never a
silent ship, never an auto-approval.

The craft and reader render ledgers are separate, and that is deliberate: the worst case is
three craft renders plus three reader renders. They read the same render and one correction
carries both, so the usual case is one render per round, not two.
