ALTER TYPE "ProjectImageCategory" ADD VALUE IF NOT EXISTS 'gallery';
ALTER TYPE "ProjectImageCategory" ADD VALUE IF NOT EXISTS 'floor_plan';

ALTER TABLE "projects"
  ADD COLUMN IF NOT EXISTS "overview" TEXT,
  ADD COLUMN IF NOT EXISTS "brochure_url" TEXT,
  ADD COLUMN IF NOT EXISTS "video_url" TEXT,
  ADD COLUMN IF NOT EXISTS "virtual_tour_url" TEXT,
  ADD COLUMN IF NOT EXISTS "possession_date" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "payment_plan" JSONB,
  ADD COLUMN IF NOT EXISTS "is_featured" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "featured_order" INTEGER;

CREATE INDEX IF NOT EXISTS "projects_is_featured_featured_order_idx" ON "projects" ("is_featured", "featured_order");

CREATE TABLE IF NOT EXISTS "project_unit_types" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "unit_type" TEXT NOT NULL,
  "size_from" INTEGER,
  "size_to" INTEGER,
  "price_from" DOUBLE PRECISION,
  CONSTRAINT "project_unit_types_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "project_unit_types"
    ADD CONSTRAINT "project_unit_types_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "project_unit_types_project_id_idx"
  ON "project_unit_types"("project_id");

CREATE TABLE IF NOT EXISTS "project_floor_plans" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "unit_type" TEXT NOT NULL,
  "bedrooms" INTEGER,
  "size" TEXT,
  "price" TEXT,
  "image_url" TEXT,
  "s3_key" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_floor_plans_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "project_floor_plans"
    ADD CONSTRAINT "project_floor_plans_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "project_floor_plans_project_id_idx"
  ON "project_floor_plans"("project_id");

ALTER TABLE "project_floor_plans"
  ADD COLUMN IF NOT EXISTS "bathrooms" INTEGER;
