-- Additive: existing approvals deliberately retain NULL and require reapproval
-- before approval-protected publishing. No owner data or approval history is removed.
ALTER TABLE "Post" ADD COLUMN "approvalMaterialHash" TEXT;
