-- CreateEnum
CREATE TYPE "CourtChangeKind" AS ENUM ('HEARING_DATE', 'NEW_HEARING', 'STATUS');

-- CreateEnum
CREATE TYPE "CourtChangeStatus" AS ENUM ('PENDING', 'APPLIED', 'DISMISSED');

-- CreateTable
CREATE TABLE "CourtChange" (
    "id" TEXT NOT NULL,
    "caseId" TEXT,
    "origin" TEXT NOT NULL DEFAULT 'UPLOAD',
    "kind" "CourtChangeKind" NOT NULL,
    "caseReference" TEXT,
    "hearingId" TEXT,
    "oldValue" TEXT,
    "newStartsAt" TIMESTAMP(3),
    "newStatus" TEXT,
    "excerpt" TEXT NOT NULL,
    "sourceDocumentId" TEXT,
    "status" "CourtChangeStatus" NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT NOT NULL,
    "appliedById" TEXT,
    "appliedAt" TIMESTAMP(3),
    "messageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourtChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourtChange_status_createdAt_idx" ON "CourtChange"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CourtChange_caseId_idx" ON "CourtChange"("caseId");

-- AddForeignKey
ALTER TABLE "CourtChange" ADD CONSTRAINT "CourtChange_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "CourtChange" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourtChange" FORCE ROW LEVEL SECURITY;
-- A notice not yet matched to a case is visible to the office, which uploads them.
CREATE POLICY court_change_read ON "CourtChange" FOR SELECT USING (
  app_staff() AND (("caseId" IS NULL AND app_office())
    OR ("caseId" IS NOT NULL AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "CourtChange"."caseId")))
);
CREATE POLICY court_change_create ON "CourtChange" FOR INSERT WITH CHECK (app_office() AND "createdById" = app_user());
CREATE POLICY court_change_update ON "CourtChange" FOR UPDATE USING (app_office()) WITH CHECK (app_office());
