-- CreateEnum
CREATE TYPE "CoverageStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "HandoverReason" AS ENUM ('LEAVE', 'DEPARTURE', 'OTHER');

-- CreateEnum
CREATE TYPE "HandoverItemKind" AS ENUM ('CASE_LEAD', 'CASE_TRAINEE', 'TASK');

-- CreateEnum
CREATE TYPE "OriginalKind" AS ENUM ('POWER_OF_ATTORNEY', 'CONTRACT', 'DEED', 'CHEQUE', 'IDENTITY', 'OTHER');

-- CreateEnum
CREATE TYPE "OriginalStatus" AS ENUM ('IN_OFFICE', 'CHECKED_OUT', 'RETURNED');

-- CreateEnum
CREATE TYPE "OriginalAction" AS ENUM ('RECEIVED', 'CHECKED_OUT', 'CHECKED_IN', 'MOVED', 'RETURNED_TO_CLIENT');

-- CreateEnum
CREATE TYPE "FilingKind" AS ENUM ('MEMO', 'REQUEST', 'PLEADING', 'APPEAL', 'OTHER');

-- CreateEnum
CREATE TYPE "FilingStatus" AS ENUM ('READY', 'FILED', 'RETURNED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ApprovalKind" AS ENUM ('SETTLEMENT', 'EXPENSE', 'OTHER');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ServiceMethod" AS ENUM ('PROCESS_SERVER', 'REGISTERED_MAIL', 'PUBLICATION', 'ELECTRONIC', 'IN_PERSON', 'OTHER');

-- CreateEnum
CREATE TYPE "ServiceResult" AS ENUM ('SERVED', 'PENDING', 'REFUSED', 'NOT_FOUND', 'WRONG_ADDRESS', 'OTHER');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('DRAFT', 'APPROVED', 'SHARED');

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "mergedIntoId" TEXT;

-- AlterTable
ALTER TABLE "LegalCase" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "estimatedMinutes" INTEGER;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "estimatedMinutes" INTEGER;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "redactedFromId" TEXT,
ADD COLUMN     "redactions" JSONB;

-- CreateTable
CREATE TABLE "HearingCoverage" (
    "id" TEXT NOT NULL,
    "hearingId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "note" TEXT,
    "status" "CoverageStatus" NOT NULL DEFAULT 'PENDING',
    "details" JSONB NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HearingCoverage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Handover" (
    "id" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "reason" "HandoverReason" NOT NULL,
    "note" TEXT,
    "startsOn" TIMESTAMP(3),
    "endsOn" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Handover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HandoverItem" (
    "id" TEXT NOT NULL,
    "handoverId" TEXT NOT NULL,
    "kind" "HandoverItemKind" NOT NULL,
    "entityId" TEXT NOT NULL,
    "caseId" TEXT,
    "label" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "acknowledgedAt" TIMESTAMP(3),

    CONSTRAINT "HandoverItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OriginalDocument" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "kind" "OriginalKind" NOT NULL,
    "title" TEXT NOT NULL,
    "deliveredBy" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "receivedById" TEXT NOT NULL,
    "location" TEXT NOT NULL,
    "status" "OriginalStatus" NOT NULL DEFAULT 'IN_OFFICE',
    "holder" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "OriginalDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OriginalMovement" (
    "id" TEXT NOT NULL,
    "originalId" TEXT NOT NULL,
    "action" "OriginalAction" NOT NULL,
    "person" TEXT,
    "location" TEXT,
    "note" TEXT,
    "at" TIMESTAMP(3) NOT NULL,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OriginalMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Filing" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "draftId" TEXT,
    "title" TEXT NOT NULL,
    "kind" "FilingKind" NOT NULL DEFAULT 'MEMO',
    "status" "FilingStatus" NOT NULL DEFAULT 'READY',
    "court" TEXT,
    "dueAt" TIMESTAMP(3),
    "filedAt" TIMESTAMP(3),
    "incomingNumber" TEXT,
    "receiptDocumentId" TEXT,
    "filedById" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Filing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientApproval" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "kind" "ApprovalKind" NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "amount" DECIMAL(12,2),
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "responseNote" TEXT,
    "viewedAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "requestedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseClosing" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "feesSettled" BOOLEAN NOT NULL DEFAULT false,
    "expensesSettled" BOOLEAN NOT NULL DEFAULT false,
    "originalsReturned" BOOLEAN NOT NULL DEFAULT false,
    "finalCopyDelivered" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "startedById" TEXT NOT NULL,
    "completedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CaseClosing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceParty" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "address" TEXT,
    "servedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ServiceParty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceAttempt" (
    "id" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "method" "ServiceMethod" NOT NULL,
    "attemptedAt" TIMESTAMP(3) NOT NULL,
    "result" "ServiceResult" NOT NULL,
    "proofDocumentId" TEXT,
    "notes" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServiceAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LawWatch" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LawWatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LawRevision" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "publishedAt" TEXT,
    "effectiveAt" TEXT,
    "reference" TEXT,
    "changes" JSONB NOT NULL,
    "added" INTEGER NOT NULL DEFAULT 0,
    "removed" INTEGER NOT NULL DEFAULT 0,
    "changed" INTEGER NOT NULL DEFAULT 0,
    "recordedById" TEXT NOT NULL,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LawRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientReport" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "sharedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "HearingCoverage_toUserId_status_idx" ON "HearingCoverage"("toUserId", "status");

-- CreateIndex
CREATE INDEX "HearingCoverage_hearingId_idx" ON "HearingCoverage"("hearingId");

-- CreateIndex
CREATE INDEX "Handover_fromUserId_createdAt_idx" ON "Handover"("fromUserId", "createdAt");

-- CreateIndex
CREATE INDEX "HandoverItem_toUserId_acknowledgedAt_idx" ON "HandoverItem"("toUserId", "acknowledgedAt");

-- CreateIndex
CREATE INDEX "HandoverItem_handoverId_idx" ON "HandoverItem"("handoverId");

-- CreateIndex
CREATE INDEX "OriginalDocument_caseId_idx" ON "OriginalDocument"("caseId");

-- CreateIndex
CREATE INDEX "OriginalDocument_status_idx" ON "OriginalDocument"("status");

-- CreateIndex
CREATE INDEX "OriginalMovement_originalId_at_idx" ON "OriginalMovement"("originalId", "at");

-- CreateIndex
CREATE INDEX "Filing_caseId_createdAt_idx" ON "Filing"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "Filing_status_dueAt_idx" ON "Filing"("status", "dueAt");

-- CreateIndex
CREATE INDEX "ClientApproval_caseId_createdAt_idx" ON "ClientApproval"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "ClientApproval_clientId_status_idx" ON "ClientApproval"("clientId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CaseClosing_caseId_key" ON "CaseClosing"("caseId");

-- CreateIndex
CREATE INDEX "ServiceParty_caseId_idx" ON "ServiceParty"("caseId");

-- CreateIndex
CREATE INDEX "ServiceAttempt_partyId_attemptedAt_idx" ON "ServiceAttempt"("partyId", "attemptedAt");

-- CreateIndex
CREATE UNIQUE INDEX "LawWatch_userId_sourceId_key" ON "LawWatch"("userId", "sourceId");

-- CreateIndex
CREATE INDEX "LawRevision_sourceId_detectedAt_idx" ON "LawRevision"("sourceId", "detectedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ClientReport_clientId_month_key" ON "ClientReport"("clientId", "month");

-- AddForeignKey
ALTER TABLE "HearingCoverage" ADD CONSTRAINT "HearingCoverage_hearingId_fkey" FOREIGN KEY ("hearingId") REFERENCES "Hearing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HandoverItem" ADD CONSTRAINT "HandoverItem_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "Handover"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OriginalDocument" ADD CONSTRAINT "OriginalDocument_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OriginalMovement" ADD CONSTRAINT "OriginalMovement_originalId_fkey" FOREIGN KEY ("originalId") REFERENCES "OriginalDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Filing" ADD CONSTRAINT "Filing_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CaseClosing" ADD CONSTRAINT "CaseClosing_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceParty" ADD CONSTRAINT "ServiceParty_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceAttempt" ADD CONSTRAINT "ServiceAttempt_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "ServiceParty"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LawWatch" ADD CONSTRAINT "LawWatch_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "LegalSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LawRevision" ADD CONSTRAINT "LawRevision_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "LegalSource"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Integrity rules the API also checks ─────────────────────────────────────
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_amount_check" CHECK ("amount" IS NULL OR "amount" >= 0);
ALTER TABLE "LegalCase" ADD CONSTRAINT "LegalCase_estimate_check" CHECK ("estimatedMinutes" IS NULL OR "estimatedMinutes" > 0);
ALTER TABLE "Task" ADD CONSTRAINT "Task_estimate_check" CHECK ("estimatedMinutes" IS NULL OR "estimatedMinutes" > 0);
-- One live coverage request per hearing.
CREATE UNIQUE INDEX "HearingCoverage_active_key" ON "HearingCoverage"("hearingId") WHERE "status" IN ('PENDING', 'ACCEPTED');

-- What the client saw cannot change after it is sent, and an answer is final.
CREATE FUNCTION protect_client_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."title" IS DISTINCT FROM OLD."title" OR NEW."body" IS DISTINCT FROM OLD."body"
    OR NEW."amount" IS DISTINCT FROM OLD."amount" OR NEW."kind" IS DISTINCT FROM OLD."kind"
    OR NEW."caseId" IS DISTINCT FROM OLD."caseId" OR NEW."requestedById" IS DISTINCT FROM OLD."requestedById"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
    OR (NEW."clientId" IS DISTINCT FROM OLD."clientId" AND coalesce(current_setting('app.merge', true), '') <> 'on') THEN
    RAISE EXCEPTION 'The wording of an approval request is fixed once sent';
  END IF;
  IF OLD."status" <> 'PENDING' AND (NEW."status" IS DISTINCT FROM OLD."status"
    OR NEW."responseNote" IS DISTINCT FROM OLD."responseNote" OR NEW."respondedAt" IS DISTINCT FROM OLD."respondedAt") THEN
    RAISE EXCEPTION 'An answered or cancelled approval request is final';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER client_approval_fixed BEFORE UPDATE ON "ClientApproval" FOR EACH ROW EXECUTE FUNCTION protect_client_approval();

-- ── Row level security ──────────────────────────────────────────────────────
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['HearingCoverage', 'Handover', 'HandoverItem', 'OriginalDocument', 'OriginalMovement',
    'Filing', 'ClientApproval', 'CaseClosing', 'ServiceParty', 'ServiceAttempt', 'LawWatch', 'LawRevision', 'ClientReport']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
  END LOOP;
END $$;

-- Coverage: the people involved and the office see a request; anyone who can see the hearing may ask.
CREATE POLICY coverage_read ON "HearingCoverage" FOR SELECT USING (
  app_office() OR (app_staff() AND app_user() IN ("fromUserId", "toUserId", "requestedById"))
);
CREATE POLICY coverage_create ON "HearingCoverage" FOR INSERT WITH CHECK (
  app_staff() AND "requestedById" = app_user() AND "status" = 'PENDING'
  AND EXISTS (SELECT 1 FROM "Hearing" h WHERE h.id = "HearingCoverage"."hearingId")
);
CREATE POLICY coverage_update ON "HearingCoverage" FOR UPDATE
  USING (app_office() OR (app_staff() AND app_user() IN ("fromUserId", "toUserId", "requestedById")))
  WITH CHECK (app_office() OR (app_staff() AND app_user() IN ("fromUserId", "toUserId", "requestedById")));

-- Handover is the senior lawyer's; a receiver sees and confirms the items handed to them.
CREATE POLICY handover_senior ON "Handover" FOR ALL USING (app_role() = 'SENIOR_LAWYER') WITH CHECK (app_role() = 'SENIOR_LAWYER');
CREATE POLICY handover_receiver_read ON "Handover" FOR SELECT USING (
  app_staff() AND EXISTS (SELECT 1 FROM "HandoverItem" i WHERE i."handoverId" = "Handover".id AND i."toUserId" = app_user())
);
CREATE POLICY handover_item_senior ON "HandoverItem" FOR ALL USING (app_role() = 'SENIOR_LAWYER') WITH CHECK (app_role() = 'SENIOR_LAWYER');
CREATE POLICY handover_item_receiver_read ON "HandoverItem" FOR SELECT USING (app_staff() AND "toUserId" = app_user());
CREATE POLICY handover_item_receiver_ack ON "HandoverItem" FOR UPDATE
  USING (app_staff() AND "toUserId" = app_user()) WITH CHECK (app_staff() AND "toUserId" = app_user());

-- Originals and their custody log follow the case; the log is append-only.
CREATE POLICY original_read ON "OriginalDocument" FOR SELECT USING (
  app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "OriginalDocument"."caseId")
);
CREATE POLICY original_create ON "OriginalDocument" FOR INSERT WITH CHECK (
  app_staff() AND "receivedById" = app_user() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "OriginalDocument"."caseId")
);
CREATE POLICY original_update ON "OriginalDocument" FOR UPDATE
  USING (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "OriginalDocument"."caseId"))
  WITH CHECK (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "OriginalDocument"."caseId"));
CREATE POLICY original_movement_read ON "OriginalMovement" FOR SELECT USING (
  EXISTS (SELECT 1 FROM "OriginalDocument" o WHERE o.id = "OriginalMovement"."originalId")
);
CREATE POLICY original_movement_create ON "OriginalMovement" FOR INSERT WITH CHECK (
  "recordedById" = app_user() AND EXISTS (SELECT 1 FROM "OriginalDocument" o WHERE o.id = "OriginalMovement"."originalId")
);

CREATE POLICY filing_read ON "Filing" FOR SELECT USING (
  app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "Filing"."caseId")
);
CREATE POLICY filing_create ON "Filing" FOR INSERT WITH CHECK (
  app_staff() AND "createdById" = app_user() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "Filing"."caseId")
);
CREATE POLICY filing_update ON "Filing" FOR UPDATE
  USING (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "Filing"."caseId"))
  WITH CHECK (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "Filing"."caseId"));

-- Approvals: the office sends them; the client reads and answers only their own pending ones.
CREATE POLICY approval_staff_read ON "ClientApproval" FOR SELECT USING (
  app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "ClientApproval"."caseId")
);
CREATE POLICY approval_create ON "ClientApproval" FOR INSERT WITH CHECK (
  app_office() AND "requestedById" = app_user() AND "status" = 'PENDING'
  AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "ClientApproval"."caseId" AND lc."clientId" = "ClientApproval"."clientId")
);
CREATE POLICY approval_office_update ON "ClientApproval" FOR UPDATE USING (app_office()) WITH CHECK (app_office());
CREATE POLICY approval_client_read ON "ClientApproval" FOR SELECT USING (
  app_role() = 'CLIENT' AND "clientId" = app_client() AND "status" <> 'CANCELLED'
);
CREATE POLICY approval_client_answer ON "ClientApproval" FOR UPDATE
  USING (app_role() = 'CLIENT' AND "clientId" = app_client() AND "status" = 'PENDING')
  WITH CHECK (app_role() = 'CLIENT' AND "clientId" = app_client() AND "status" IN ('PENDING', 'APPROVED', 'REJECTED'));

CREATE POLICY closing_read ON "CaseClosing" FOR SELECT USING (
  app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "CaseClosing"."caseId")
);
CREATE POLICY closing_senior ON "CaseClosing" FOR ALL USING (app_role() = 'SENIOR_LAWYER') WITH CHECK (app_role() = 'SENIOR_LAWYER');

CREATE POLICY service_party_read ON "ServiceParty" FOR SELECT USING (
  app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "ServiceParty"."caseId")
);
CREATE POLICY service_party_write ON "ServiceParty" FOR INSERT WITH CHECK (
  app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "ServiceParty"."caseId")
);
CREATE POLICY service_party_update ON "ServiceParty" FOR UPDATE
  USING (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "ServiceParty"."caseId"))
  WITH CHECK (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "ServiceParty"."caseId"));
CREATE POLICY service_attempt_read ON "ServiceAttempt" FOR SELECT USING (
  EXISTS (SELECT 1 FROM "ServiceParty" p WHERE p.id = "ServiceAttempt"."partyId")
);
CREATE POLICY service_attempt_create ON "ServiceAttempt" FOR INSERT WITH CHECK (
  "recordedById" = app_user() AND EXISTS (SELECT 1 FROM "ServiceParty" p WHERE p.id = "ServiceAttempt"."partyId")
);

CREATE POLICY law_watch_owner ON "LawWatch" FOR ALL
  USING (app_staff() AND "userId" = app_user()) WITH CHECK (app_staff() AND "userId" = app_user());
CREATE POLICY law_revision_read ON "LawRevision" FOR SELECT USING (app_staff());
CREATE POLICY law_revision_create ON "LawRevision" FOR INSERT WITH CHECK (app_role() = 'SENIOR_LAWYER');

CREATE POLICY client_report_office ON "ClientReport" FOR ALL USING (app_office()) WITH CHECK (app_office());
CREATE POLICY client_report_client_read ON "ClientReport" FOR SELECT USING (
  app_role() = 'CLIENT' AND "clientId" = app_client() AND "status" = 'SHARED'
);

-- Merging two client records moves their cases; the API turns this on for that one transaction.
CREATE POLICY case_client_merge ON "LegalCase" FOR UPDATE
  USING (app_office() AND coalesce(current_setting('app.merge', true), '') = 'on')
  WITH CHECK (app_office() AND coalesce(current_setting('app.merge', true), '') = 'on');
