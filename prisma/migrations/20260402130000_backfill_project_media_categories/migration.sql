UPDATE "project_media"
SET "category" = 'hero'::"ProjectImageCategory"
WHERE LOWER(COALESCE("media_type", '')) = 'hero'
  AND "category" IS NULL;

UPDATE "project_media"
SET "category" = 'gallery'::"ProjectImageCategory"
WHERE LOWER(COALESCE("media_type", '')) IN ('gallery', 'featured')
  AND "category" IS NULL;

UPDATE "project_media"
SET "category" = 'floor_plan'::"ProjectImageCategory"
WHERE LOWER(COALESCE("media_type", '')) IN ('floor_plan', 'floor-plan', 'floorplan')
  AND "category" IS NULL;