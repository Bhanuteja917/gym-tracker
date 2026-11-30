-- AlterTable: everyone who already has an account stays active.
ALTER TABLE "user" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'active',
ADD COLUMN "admittedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "app_config" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_config_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "user_status_createdAt_idx" ON "user"("status", "createdAt");
