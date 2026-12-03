-- Automatic Viber/SMS messages were dropped: the shop sends email only.
-- Viber/SMS rows only ever came from the mock provider (nothing was delivered), so they go.
DELETE FROM "Message" WHERE "channel" IN ('VIBER', 'SMS');

-- AlterEnum
CREATE TYPE "MessageChannel_new" AS ENUM ('EMAIL');
ALTER TABLE "Message" ALTER COLUMN "channel" TYPE "MessageChannel_new" USING ("channel"::text::"MessageChannel_new");
ALTER TYPE "MessageChannel" RENAME TO "MessageChannel_old";
ALTER TYPE "MessageChannel_new" RENAME TO "MessageChannel";
DROP TYPE "MessageChannel_old";
