DO $$
BEGIN
  CREATE TYPE "ProjectStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "projects" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "developer_id" TEXT NOT NULL,
  "country_iso2" CHAR(2),
  "city" TEXT,
  "community" TEXT,
  "description" TEXT,
  "highlights_json" TEXT,
  "completion_year" INTEGER,
  "starting_price" DOUBLE PRECISION,
  "golden_visa" BOOLEAN NOT NULL DEFAULT false,
  "cover_image" TEXT,
  "status" "ProjectStatus" NOT NULL DEFAULT 'DRAFT',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "projects_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "projects_slug_key" ON "projects"("slug");
CREATE INDEX IF NOT EXISTS "projects_developer_id_idx" ON "projects"("developer_id");
CREATE INDEX IF NOT EXISTS "projects_status_idx" ON "projects"("status");
CREATE INDEX IF NOT EXISTS "projects_city_idx" ON "projects"("city");
CREATE INDEX IF NOT EXISTS "projects_golden_visa_idx" ON "projects"("golden_visa");
CREATE INDEX IF NOT EXISTS "projects_name_idx" ON "projects"("name");
CREATE INDEX IF NOT EXISTS "projects_country_iso2_city_idx" ON "projects"("country_iso2", "city");

DO $$
BEGIN
  ALTER TABLE "projects"
    ADD CONSTRAINT "projects_developer_id_fkey"
    FOREIGN KEY ("developer_id") REFERENCES "developers"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "project_media" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "media_url" TEXT NOT NULL,
  "media_type" TEXT NOT NULL,
  "s3_key" TEXT,
  "sort_order" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_media_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "project_media_project_id_idx" ON "project_media"("project_id");

DO $$
BEGIN
  ALTER TABLE "project_media"
    ADD CONSTRAINT "project_media_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "project_leads" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "message" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_leads_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "project_leads_project_id_idx" ON "project_leads"("project_id");
CREATE INDEX IF NOT EXISTS "project_leads_email_idx" ON "project_leads"("email");

DO $$
BEGIN
  ALTER TABLE "project_leads"
    ADD CONSTRAINT "project_leads_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ProjectImageCategory') THEN
    CREATE TYPE "ProjectImageCategory" AS ENUM ('interior', 'exterior', 'amenities', 'lifestyle');
  END IF;
END$$;

ALTER TABLE "project_media"
  ADD COLUMN IF NOT EXISTS "label" TEXT,
  ADD COLUMN IF NOT EXISTS "category" "ProjectImageCategory";

