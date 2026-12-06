DO $$
BEGIN
  CREATE TYPE "BlogStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'SCHEDULED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "categories" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "parentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "categories_parentId_fkey"
    FOREIGN KEY ("parentId") REFERENCES "categories"("id")
    ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "categories_slug_key" ON "categories"("slug");

CREATE TABLE IF NOT EXISTS "tags" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "tags_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "tags_slug_key" ON "tags"("slug");

CREATE TABLE IF NOT EXISTS "blogs" (
  "id" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "excerpt" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "contentJson" JSONB,
  "content_html" TEXT,
  "featuredImageUrl" TEXT,
  "featuredImageAlt" TEXT,
  "targetKeyword" TEXT NOT NULL,
  "metaTitle" TEXT NOT NULL,
  "metaDescription" TEXT NOT NULL,
  "canonicalUrl" TEXT,
  "status" "BlogStatus" NOT NULL DEFAULT 'DRAFT',
  "publishAt" TIMESTAMP(3),
  "authorId" TEXT NOT NULL,
  "categoryId" TEXT NOT NULL,
  "seoScore" INTEGER NOT NULL,
  "readTimeMinutes" INTEGER NOT NULL,
  "views" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "blogs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "blogs_authorId_fkey"
    FOREIGN KEY ("authorId") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "blogs_categoryId_fkey"
    FOREIGN KEY ("categoryId") REFERENCES "categories"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "blogs_slug_key" ON "blogs"("slug");
CREATE INDEX IF NOT EXISTS "blogs_status_idx" ON "blogs"("status");
CREATE INDEX IF NOT EXISTS "blogs_publishAt_idx" ON "blogs"("publishAt");
CREATE INDEX IF NOT EXISTS "blogs_createdAt_idx" ON "blogs"("createdAt");
CREATE INDEX IF NOT EXISTS "blogs_status_publishAt_createdAt_idx"
  ON "blogs"("status", "publishAt", "createdAt");
CREATE INDEX IF NOT EXISTS "blogs_authorId_idx" ON "blogs"("authorId");
CREATE INDEX IF NOT EXISTS "blogs_categoryId_idx" ON "blogs"("categoryId");
CREATE INDEX IF NOT EXISTS "blogs_slug_idx" ON "blogs"("slug");
CREATE INDEX IF NOT EXISTS "blogs_views_idx" ON "blogs"("views");
CREATE INDEX IF NOT EXISTS "blogs_seoScore_idx" ON "blogs"("seoScore");

CREATE TABLE IF NOT EXISTS "blog_tags" (
  "blogId" TEXT NOT NULL,
  "tagId" TEXT NOT NULL,
  CONSTRAINT "blog_tags_pkey" PRIMARY KEY ("blogId", "tagId"),
  CONSTRAINT "blog_tags_blogId_fkey"
    FOREIGN KEY ("blogId") REFERENCES "blogs"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "blog_tags_tagId_fkey"
    FOREIGN KEY ("tagId") REFERENCES "tags"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "project_amenities" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "icon" TEXT,
  "category" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_amenities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_amenities_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "project_amenities_project_id_idx"
  ON "project_amenities"("project_id");

CREATE TABLE IF NOT EXISTS "project_videos" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "video_url" TEXT NOT NULL,
  "title" TEXT,
  "thumbnail" TEXT,
  "sort_order" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_videos_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_videos_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "project_videos_project_id_idx"
  ON "project_videos"("project_id");

CREATE TABLE IF NOT EXISTS "project_locations" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "latitude" DOUBLE PRECISION,
  "longitude" DOUBLE PRECISION,
  "address" TEXT,
  "map_url" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "project_locations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_locations_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "project_locations_project_id_key"
  ON "project_locations"("project_id");

CREATE TABLE IF NOT EXISTS "project_nearby_places" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT,
  "distance" TEXT,
  "sort_order" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_nearby_places_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_nearby_places_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "project_nearby_places_project_id_idx"
  ON "project_nearby_places"("project_id");

CREATE TABLE IF NOT EXISTS "project_brochures" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "file_url" TEXT NOT NULL,
  "s3_key" TEXT,
  "file_name" TEXT NOT NULL,
  "file_size" INTEGER,
  "mime_type" TEXT NOT NULL DEFAULT 'application/pdf',
  "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_brochures_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "project_brochures_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "project_brochures_project_id_key"
  ON "project_brochures"("project_id");

CREATE TABLE IF NOT EXISTS "brochure_downloads" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "ip_address" TEXT,
  "user_agent" TEXT,
  "downloaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "brochure_downloads_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "brochure_downloads_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "brochure_downloads_project_id_fkey"
    FOREIGN KEY ("project_id") REFERENCES "projects"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "brochure_downloads_user_id_idx"
  ON "brochure_downloads"("user_id");
CREATE INDEX IF NOT EXISTS "brochure_downloads_project_id_idx"
  ON "brochure_downloads"("project_id");
CREATE INDEX IF NOT EXISTS "brochure_downloads_downloaded_at_idx"
  ON "brochure_downloads"("downloaded_at");
