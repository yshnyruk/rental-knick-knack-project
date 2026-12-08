-- A session keeps the proved email; the role is decided from it on each request.
ALTER TABLE "Session" ADD COLUMN "email" TEXT, ADD COLUMN "lastUsedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "Session" s SET "email" = c."email" FROM "Customer" c WHERE c."id" = s."customerId";
-- Owner sessions never recorded which address signed in, so the owner signs in once more.
DELETE FROM "Session" WHERE "email" IS NULL;
ALTER TABLE "Session" ALTER COLUMN "email" SET NOT NULL, DROP COLUMN "role";
DROP TYPE "Role";
