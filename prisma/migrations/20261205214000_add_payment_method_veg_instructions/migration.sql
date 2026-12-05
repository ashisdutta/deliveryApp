-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN "isVeg" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "paymentMethod" TEXT NOT NULL DEFAULT 'ONLINE';

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN "instructions" TEXT;

