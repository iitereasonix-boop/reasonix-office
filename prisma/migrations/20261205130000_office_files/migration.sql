-- CreateEnum
CREATE TYPE "ClaimEntryKind" AS ENUM ('PAYMENT', 'FEE');

-- CreateEnum
CREATE TYPE "ExpiringKind" AS ENUM ('POWER_OF_ATTORNEY', 'AUTHORIZATION', 'IDENTITY', 'COMMERCIAL_REGISTER', 'OTHER');

-- CreateEnum
CREATE TYPE "AssignmentStatus" AS ENUM ('SENT', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('VERIFYING', 'VERIFIED', 'IN_TRANSFER', 'TRANSFERRED', 'CLOSED');

-- AlterTable
ALTER TABLE "LegalCase" ADD COLUMN     "groupId" TEXT;

-- CreateTable
CREATE TABLE "MoneyClaim" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "principal" DECIMAL(14,3) NOT NULL,
    "startsOn" TIMESTAMP(3) NOT NULL,
    "annualRate" DECIMAL(7,3) NOT NULL DEFAULT 0,
    "rateBasis" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "MoneyClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimEntry" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "kind" "ClaimEntryKind" NOT NULL,
    "on" TIMESTAMP(3) NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "description" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClaimStatement" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "asOf" TIMESTAMP(3) NOT NULL,
    "total" DECIMAL(14,3) NOT NULL,
    "lines" JSONB NOT NULL,
    "approvedById" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClaimStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpiringDocument" (
    "id" TEXT NOT NULL,
    "caseId" TEXT,
    "clientId" TEXT,
    "kind" "ExpiringKind" NOT NULL,
    "title" TEXT NOT NULL,
    "holderName" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "remindDays" INTEGER NOT NULL DEFAULT 30,
    "responsibleId" TEXT NOT NULL,
    "renewedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ExpiringDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Correspondent" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "governorate" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Correspondent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CorrespondentAssignment" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "correspondentId" TEXT NOT NULL,
    "task" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3),
    "documentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "status" "AssignmentStatus" NOT NULL DEFAULT 'SENT',
    "openedAt" TIMESTAMP(3),
    "resultNote" TEXT,
    "resultAt" TIMESTAMP(3),
    "expenseAmount" DECIMAL(12,2),
    "expenseNote" TEXT,
    "expenseRecorded" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CorrespondentAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstateHeir" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "relation" TEXT NOT NULL,
    "share" TEXT,
    "phone" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "EstateHeir_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstateAsset" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "value" DECIMAL(14,2),
    "status" "AssetStatus" NOT NULL DEFAULT 'VERIFYING',
    "documents" JSONB NOT NULL DEFAULT '[]',
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "EstateAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EstateDebt" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "creditor" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "EstateDebt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CaseGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "description" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "CaseGroup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MoneyClaim_caseId_idx" ON "MoneyClaim"("caseId");

-- CreateIndex
CREATE INDEX "ClaimEntry_claimId_on_idx" ON "ClaimEntry"("claimId", "on");

-- CreateIndex
CREATE INDEX "ClaimStatement_claimId_asOf_idx" ON "ClaimStatement"("claimId", "asOf");

-- CreateIndex
CREATE INDEX "ExpiringDocument_expiresAt_idx" ON "ExpiringDocument"("expiresAt");

-- CreateIndex
CREATE INDEX "ExpiringDocument_responsibleId_idx" ON "ExpiringDocument"("responsibleId");

-- CreateIndex
CREATE UNIQUE INDEX "CorrespondentAssignment_tokenHash_key" ON "CorrespondentAssignment"("tokenHash");

-- CreateIndex
CREATE INDEX "CorrespondentAssignment_caseId_idx" ON "CorrespondentAssignment"("caseId");

-- CreateIndex
CREATE INDEX "CorrespondentAssignment_status_idx" ON "CorrespondentAssignment"("status");

-- CreateIndex
CREATE INDEX "EstateHeir_caseId_idx" ON "EstateHeir"("caseId");

-- CreateIndex
CREATE INDEX "EstateAsset_caseId_idx" ON "EstateAsset"("caseId");

-- CreateIndex
CREATE INDEX "EstateDebt_caseId_idx" ON "EstateDebt"("caseId");

-- AddForeignKey
ALTER TABLE "LegalCase" ADD CONSTRAINT "LegalCase_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "CaseGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MoneyClaim" ADD CONSTRAINT "MoneyClaim_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimEntry" ADD CONSTRAINT "ClaimEntry_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "MoneyClaim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClaimStatement" ADD CONSTRAINT "ClaimStatement_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "MoneyClaim"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CorrespondentAssignment" ADD CONSTRAINT "CorrespondentAssignment_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CorrespondentAssignment" ADD CONSTRAINT "CorrespondentAssignment_correspondentId_fkey" FOREIGN KEY ("correspondentId") REFERENCES "Correspondent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstateHeir" ADD CONSTRAINT "EstateHeir_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstateAsset" ADD CONSTRAINT "EstateAsset_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EstateDebt" ADD CONSTRAINT "EstateDebt_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "MoneyClaim" ADD CONSTRAINT "MoneyClaim_amounts_check" CHECK ("principal" >= 0 AND "annualRate" >= 0 AND "annualRate" <= 100);
ALTER TABLE "ClaimEntry" ADD CONSTRAINT "ClaimEntry_amount_check" CHECK ("amount" > 0);
ALTER TABLE "ExpiringDocument" ADD CONSTRAINT "ExpiringDocument_remind_check" CHECK ("remindDays" BETWEEN 0 AND 365);

-- An approved claim statement is a record of what the office stated; it is never edited.
CREATE TRIGGER claim_statement_fixed BEFORE UPDATE OR DELETE ON "ClaimStatement" FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['MoneyClaim', 'ClaimEntry', 'ClaimStatement', 'ExpiringDocument', 'Correspondent',
    'CorrespondentAssignment', 'EstateHeir', 'EstateAsset', 'EstateDebt', 'CaseGroup']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
  END LOOP;
END $$;

-- Case-bound records follow the case: anyone on the team who can open the case works on them.
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['MoneyClaim', 'EstateHeir', 'EstateAsset', 'EstateDebt']
  LOOP
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = %I."caseId"))', lower(table_name) || '_read', table_name, table_name);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = %I."caseId"))', lower(table_name) || '_create', table_name, table_name);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = %I."caseId")) WITH CHECK (app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = %I."caseId"))', lower(table_name) || '_update', table_name, table_name, table_name);
  END LOOP;
END $$;

CREATE POLICY claim_entry_read ON "ClaimEntry" FOR SELECT USING (EXISTS (SELECT 1 FROM "MoneyClaim" c WHERE c.id = "ClaimEntry"."claimId"));
CREATE POLICY claim_entry_create ON "ClaimEntry" FOR INSERT WITH CHECK ("createdById" = app_user() AND EXISTS (SELECT 1 FROM "MoneyClaim" c WHERE c.id = "ClaimEntry"."claimId"));
CREATE POLICY claim_entry_delete ON "ClaimEntry" FOR DELETE USING (EXISTS (SELECT 1 FROM "MoneyClaim" c WHERE c.id = "ClaimEntry"."claimId"));
-- Only a lawyer approves a statement.
CREATE POLICY claim_statement_read ON "ClaimStatement" FOR SELECT USING (EXISTS (SELECT 1 FROM "MoneyClaim" c WHERE c.id = "ClaimStatement"."claimId"));
CREATE POLICY claim_statement_create ON "ClaimStatement" FOR INSERT WITH CHECK (
  app_role() IN ('SENIOR_LAWYER', 'TRAINEE_LAWYER') AND "approvedById" = app_user()
  AND EXISTS (SELECT 1 FROM "MoneyClaim" c WHERE c.id = "ClaimStatement"."claimId")
);

CREATE POLICY expiring_read ON "ExpiringDocument" FOR SELECT USING (
  app_office() OR (app_staff() AND ("responsibleId" = app_user()
    OR ("caseId" IS NOT NULL AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "ExpiringDocument"."caseId"))))
);
CREATE POLICY expiring_create ON "ExpiringDocument" FOR INSERT WITH CHECK (app_staff() AND "createdById" = app_user());
CREATE POLICY expiring_update ON "ExpiringDocument" FOR UPDATE
  USING (app_office() OR (app_staff() AND "responsibleId" = app_user()))
  WITH CHECK (app_office() OR (app_staff() AND "responsibleId" = app_user()));

CREATE POLICY correspondent_read ON "Correspondent" FOR SELECT USING (app_staff());
CREATE POLICY correspondent_write ON "Correspondent" FOR ALL USING (app_office()) WITH CHECK (app_office());
CREATE POLICY assignment_read ON "CorrespondentAssignment" FOR SELECT USING (
  app_staff() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "CorrespondentAssignment"."caseId")
);
CREATE POLICY assignment_create ON "CorrespondentAssignment" FOR INSERT WITH CHECK (
  app_office() AND "createdById" = app_user() AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "CorrespondentAssignment"."caseId")
);
CREATE POLICY assignment_update ON "CorrespondentAssignment" FOR UPDATE USING (app_office()) WITH CHECK (app_office());

CREATE POLICY case_group_read ON "CaseGroup" FOR SELECT USING (app_staff());
CREATE POLICY case_group_write ON "CaseGroup" FOR ALL USING (app_role() = 'SENIOR_LAWYER') WITH CHECK (app_role() = 'SENIOR_LAWYER');
