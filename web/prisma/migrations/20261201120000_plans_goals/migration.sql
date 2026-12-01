-- Plans, pace goals, weigh-ins and day swaps as synced tables (docs/OFFLINE-PLAN.md):
-- each gets version/seq/deletedAt and the sync_bump trigger like the other four.
-- user.weeklyPlan / planTemplates are moved into "plan" rows per user on their
-- next sync (src/server/plans.ts), so the JSON is parsed by tested code.

-- CreateTable
CREATE TABLE "plan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT false,
    "mode" TEXT NOT NULL DEFAULT 'weekdays',
    "days" JSONB NOT NULL,
    "startedOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "seq" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "exerciseId" TEXT,
    "muscleGroup" TEXT,
    "startValue" DOUBLE PRECISION NOT NULL,
    "targetValue" DOUBLE PRECISION NOT NULL,
    "unit" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "pace" TEXT NOT NULL,
    "ratePerWeek" DOUBLE PRECISION NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "seq" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "goal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bodyweight_log" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "measuredAt" TIMESTAMP(3) NOT NULL,
    "weight" DOUBLE PRECISION NOT NULL,
    "unit" "WeightUnit" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "seq" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "bodyweight_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "day_override" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "planDayId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "seq" BIGINT NOT NULL DEFAULT 0,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "day_override_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "workout" ADD COLUMN "planId" TEXT,
ADD COLUMN "planDayId" TEXT;

-- CreateIndex
CREATE INDEX "plan_userId_seq_idx" ON "plan"("userId", "seq");
CREATE INDEX "goal_userId_seq_idx" ON "goal"("userId", "seq");
CREATE INDEX "bodyweight_log_userId_measuredAt_idx" ON "bodyweight_log"("userId", "measuredAt" DESC);
CREATE INDEX "bodyweight_log_userId_seq_idx" ON "bodyweight_log"("userId", "seq");
CREATE INDEX "day_override_userId_seq_idx" ON "day_override"("userId", "seq");

-- AddForeignKey
ALTER TABLE "workout" ADD CONSTRAINT "workout_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "plan" ADD CONSTRAINT "plan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "goal" ADD CONSTRAINT "goal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "goal" ADD CONSTRAINT "goal_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "exercise"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "bodyweight_log" ADD CONSTRAINT "bodyweight_log_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "day_override" ADD CONSTRAINT "day_override_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Sync: a seq on every insert/update and a version bump on every update.
CREATE TRIGGER "plan_sync_bump" BEFORE INSERT OR UPDATE ON "plan"
  FOR EACH ROW EXECUTE FUNCTION "sync_bump"();
CREATE TRIGGER "goal_sync_bump" BEFORE INSERT OR UPDATE ON "goal"
  FOR EACH ROW EXECUTE FUNCTION "sync_bump"();
CREATE TRIGGER "bodyweight_log_sync_bump" BEFORE INSERT OR UPDATE ON "bodyweight_log"
  FOR EACH ROW EXECUTE FUNCTION "sync_bump"();
CREATE TRIGGER "day_override_sync_bump" BEFORE INSERT OR UPDATE ON "day_override"
  FOR EACH ROW EXECUTE FUNCTION "sync_bump"();
