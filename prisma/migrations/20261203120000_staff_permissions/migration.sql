-- Sections of the office an employee may not open, chosen by the senior lawyer.
ALTER TABLE "User" ADD COLUMN "deniedSections" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
