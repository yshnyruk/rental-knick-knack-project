-- Sign-in moves from phone codes (Viber/SMS) to email codes.
-- Accounts are keyed by the verified email; the phone is a contact detail and no longer unique.

-- DropIndex
DROP INDEX "Customer_phone_key";

-- DropIndex
DROP INDEX "OtpCode_phone_idx";

-- AlterTable
ALTER TABLE "Customer" ALTER COLUMN "phone" SET DEFAULT '';

-- Emails are compared lowercase from now on.
UPDATE "Customer" SET "email" = lower(trim("email")) WHERE "email" IS NOT NULL;

-- Phone codes live 5 minutes and can't become email codes: drop them.
DELETE FROM "OtpCode";

-- AlterTable
ALTER TABLE "OtpCode" DROP COLUMN "phone",
ADD COLUMN     "email" TEXT NOT NULL;

-- CreateIndex
CREATE INDEX "Customer_phone_idx" ON "Customer"("phone");

-- CreateIndex
CREATE INDEX "Customer_email_idx" ON "Customer"("email");

-- CreateIndex
CREATE INDEX "OtpCode_email_idx" ON "OtpCode"("email");
