-- CreateEnum
CREATE TYPE "EmailMailbox" AS ENUM ('PERSONAL', 'SHARED');

-- CreateEnum
CREATE TYPE "EmailSignatureKind" AS ENUM ('PERSONAL', 'OFFICE', 'NONE');

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('SENT', 'FAILED');

-- AlterTable
ALTER TABLE "OfficeSetting" ADD COLUMN     "emailLogo" BYTEA,
ADD COLUMN     "emailLogoMimeType" TEXT,
ADD COLUMN     "mailFromName" TEXT,
ADD COLUMN     "mailHost" TEXT,
ADD COLUMN     "mailPassword" TEXT,
ADD COLUMN     "mailPort" INTEGER,
ADD COLUMN     "mailUser" TEXT,
ADD COLUMN     "officeSignature" TEXT;

-- CreateTable
CREATE TABLE "UserSignature" (
    "userId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "jobTitle" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "extra" TEXT,
    "includeLogo" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSignature_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "EmailMessage" (
    "id" TEXT NOT NULL,
    "caseId" TEXT,
    "sentById" TEXT NOT NULL,
    "mailbox" "EmailMailbox" NOT NULL,
    "to" TEXT[],
    "cc" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "signature" "EmailSignatureKind" NOT NULL,
    "status" "EmailStatus" NOT NULL,
    "error" TEXT,
    "providerId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EmailMessage_caseId_createdAt_idx" ON "EmailMessage"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "EmailMessage_sentById_createdAt_idx" ON "EmailMessage"("sentById", "createdAt");

-- AddForeignKey
ALTER TABLE "UserSignature" ADD CONSTRAINT "UserSignature_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailMessage" ADD CONSTRAINT "EmailMessage_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "LegalCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A personal signature belongs to its owner alone: no role, the office owner included, can read or
-- change another person's signature. The server never takes a user id from the request either.
ALTER TABLE "UserSignature" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "UserSignature" FORCE ROW LEVEL SECURITY;
CREATE POLICY signature_owner ON "UserSignature" FOR ALL
  USING (app_staff() AND "userId" = app_user())
  WITH CHECK (app_staff() AND "userId" = app_user());

-- Sent mail: the sender sees their own, staff see mail on cases they can see, the office sees mail
-- outside any case. A record is written once by its sender and never changed.
ALTER TABLE "EmailMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "EmailMessage" FORCE ROW LEVEL SECURITY;
CREATE POLICY email_read ON "EmailMessage" FOR SELECT USING (
  app_staff() AND ("sentById" = app_user()
    OR ("caseId" IS NOT NULL AND EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "EmailMessage"."caseId"))
    OR ("caseId" IS NULL AND app_office()))
);
CREATE POLICY email_create ON "EmailMessage" FOR INSERT WITH CHECK (
  app_staff() AND "sentById" = app_user()
  AND ("caseId" IS NULL OR EXISTS (SELECT 1 FROM "LegalCase" lc WHERE lc.id = "EmailMessage"."caseId"))
);
