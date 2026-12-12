ALTER TABLE "ContentDraft" ADD COLUMN "captionEditedById" TEXT;

-- Infer the latest caption editor only from complete, coherent revision histories.
WITH eligible AS (
    SELECT draft."id"
    FROM "ContentDraft" draft
    JOIN "ContentDraftRevision" v ON v."draftId" = draft."id"
    GROUP BY draft."id", draft."revision", draft."content", draft."createdById"
    HAVING MIN(v."revision") = 1
       AND MAX(v."revision") = draft."revision"
       AND COUNT(*) = draft."revision"
       AND COUNT(*) FILTER (WHERE jsonb_typeof(v.material->'content') = 'string' AND v."editedById" <> '') = draft."revision"
       AND BOOL_OR(v."revision" = 1 AND v."editedById" = draft."createdById")
       AND BOOL_OR(v."revision" = draft."revision" AND (v.material->>'content') = draft."content")
), transitions AS (
    SELECT v."draftId", v."revision", v."editedById", v.material->>'content' AS caption,
        LAG(v.material->>'content') OVER (PARTITION BY v."draftId" ORDER BY v."revision") AS prior_caption
    FROM "ContentDraftRevision" v
    JOIN eligible ON eligible."id" = v."draftId"
), last_change AS (
    SELECT DISTINCT ON ("draftId") "draftId", "editedById"
    FROM transitions
    WHERE caption IS DISTINCT FROM prior_caption
    ORDER BY "draftId", "revision" DESC
)
UPDATE "ContentDraft" draft SET "captionEditedById" = last_change."editedById"
FROM last_change WHERE draft."id" = last_change."draftId";

-- Historical publication receipts remain audit evidence. Invalidate only open
-- approvals whose decision was made by the newly established caption editor.
UPDATE "ContentDraftReview" review
SET status = 'INVALIDATED', "invalidatedAt" = CURRENT_TIMESTAMP
FROM "ContentDraft" draft
WHERE review."draftId" = draft."id"
  AND review."organizationId" = draft."organizationId"
  AND review."decidedById" = draft."captionEditedById"
  AND review.status = 'APPROVED'
  AND review.receipt IS NULL
  AND review.material->>'content' = draft."content"
  AND (review.component->>'role' = 'TEXT' OR review."componentSelectionHash" IS NOT NULL);
