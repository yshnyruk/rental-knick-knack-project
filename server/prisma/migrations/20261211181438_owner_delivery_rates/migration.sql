/*
  Warnings:

  - You are about to drop the `MockParcel` table. If the table is not empty, all the data it contains will be lost.

*/
-- AlterTable
ALTER TABLE "Settings" ADD COLUMN     "deliveryRates" JSONB NOT NULL DEFAULT '[{"upToGrams":500,"price":6000},{"upToGrams":1000,"price":7000},{"upToGrams":2000,"price":9500},{"upToGrams":5000,"price":11500},{"upToGrams":10000,"price":14500},{"upToGrams":20000,"price":18500},{"upToGrams":30000,"price":23000}]';

-- DropTable
DROP TABLE "MockParcel";

-- DropEnum
DROP TYPE "ParcelState";
