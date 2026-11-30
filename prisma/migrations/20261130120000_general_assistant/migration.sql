-- The general assistant researches law on the web; its conversations are kept apart.
ALTER TABLE "Conversation" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'office';
