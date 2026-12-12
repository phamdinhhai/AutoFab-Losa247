# Production and approval contract

Approval Center records change requests against the immutable submitted revision.
An optional target identifies the caption or an attachment in that snapshot. A
missing target applies to the whole submission, including historical feedback
created before this field existed. The author can read the target and reason in
Studio. A reviewer can request replacement of an inaccessible attachment.
Approval still requires verifying the original bytes. Individual component
approval, task reassignment and AI regeneration are separate work items.

Extend Campaign and CampaignItem for period planning and stable planned items. Use existing draft and campaign links before introducing additive records for missing requirements. A planned item owns required and optional slots, with role, quantity, due date and assignment. A slot selects an immutable deliverable version. Human and AI work views filter the same tasks. The selected caption and ordered file versions assemble into the existing ContentDraft revision.

Campaign Planning can create an item before a draft or Page exists. A create
command is scoped to the campaign, title and actor. Each text, image or user
video slot has its own ID and assignment. Updates compare the expected item
revision and archive removed slots. Human and AI views read assignments from the
same campaign items. Planning deadlines currently display and accept Vietnam
time. Studio links a new canonical draft to the item atomically when the
author first saves. Deliverable selection and slot-level decisions still need
integration with the existing review path.

A deliverable version keeps its submitting account, origin, parent and feedback references. AI versions link to AIExecution for model, initiating actor and receipt. A human edit of AI text creates a HYBRID version. Delayed AI results may become unselected candidates. They cannot replace a changed selection or trigger a paid replay. Video from users is a file deliverable. Requested image changes create a new text-to-image candidate.

Extend the existing draft review for explicit component decisions and feedback. Require an authorized independent reviewer. A change request identifies a version or the package and records a reason. Unchanged components stay accepted within the same context. Any material change invalidates final approval. Plan sign-off is separate. The final target-specific approval freezes caption, ordered file versions and hashes, target and format. Use the native approval and worker gates for Page dispatch, and the existing manual receipt for handoff. Planned times and actual distribution status remain separate.

First browser journey: author saves and reopens a standalone draft, attaches a Drive original, submits to a distinct reviewer, then downloads the approved original and records a manual result. Extend this journey with role assignment, multiple slots, a targeted revision, and mixed origin before expanding live Page publishing. Use two authenticated sessions, PostgreSQL and worker evidence where applicable.
