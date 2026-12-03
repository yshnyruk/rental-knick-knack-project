-- AlterTable
ALTER TABLE "Settings" ALTER COLUMN "shopName" SET DEFAULT 'Evvv';

-- Rename the placeholder; keep a name the owner already set in O-16.
UPDATE "Settings" SET "shopName" = 'Evvv' WHERE "shopName" = 'НАЗВА';
