-- Contact details move from the shared customer record onto each booking and order (BR-31).
-- Customer keeps accounts only.
ALTER TABLE "Booking" ADD COLUMN "contactName" TEXT, ADD COLUMN "contactPhone" TEXT, ADD COLUMN "contactEmail" TEXT;
ALTER TABLE "Order" ADD COLUMN "contactName" TEXT, ADD COLUMN "contactPhone" TEXT, ADD COLUMN "contactEmail" TEXT;

-- An owner-entered booking may show an email the owner never typed, so none is carried over.
UPDATE "Booking" b SET "contactName" = c."name", "contactPhone" = c."phone",
  "contactEmail" = CASE WHEN b."source" = 'OWNER' THEN NULL ELSE c."email" END
FROM "Customer" c WHERE c."id" = b."customerId";
UPDATE "Order" o SET "contactName" = c."name", "contactPhone" = c."phone", "contactEmail" = c."email"
FROM "Customer" c WHERE c."id" = o."customerId";

ALTER TABLE "Booking" ALTER COLUMN "contactName" SET NOT NULL, ALTER COLUMN "contactPhone" SET NOT NULL, DROP COLUMN "customerId";
ALTER TABLE "Order" ALTER COLUMN "contactName" SET NOT NULL, ALTER COLUMN "contactPhone" SET NOT NULL, DROP COLUMN "customerId";
CREATE INDEX "Booking_contactEmail_idx" ON "Booking"("contactEmail");
CREATE INDEX "Order_contactEmail_idx" ON "Order"("contactEmail");

-- Guest records go; of two accounts with one email the older stays (the one sign-in picked).
DELETE FROM "Customer" WHERE NOT "hasAccount" OR "email" IS NULL;
DELETE FROM "Customer" c USING "Customer" older
WHERE c."email" = older."email" AND (older."createdAt", older."id") < (c."createdAt", c."id");

DROP INDEX "Customer_phone_idx";
DROP INDEX "Customer_email_idx";
ALTER TABLE "Customer" ALTER COLUMN "email" SET NOT NULL, DROP COLUMN "hasAccount";
CREATE UNIQUE INDEX "Customer_email_key" ON "Customer"("email");
