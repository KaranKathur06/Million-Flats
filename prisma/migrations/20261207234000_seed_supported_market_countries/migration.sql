INSERT INTO "countries" ("iso2", "iso3", "name", "dial_code", "region", "is_active")
VALUES
  ('IN', 'IND', 'India', '+91', 'Asia', TRUE),
  ('AE', 'ARE', 'United Arab Emirates', '+971', 'Asia', TRUE)
ON CONFLICT ("iso2") DO UPDATE
SET
  "iso3" = EXCLUDED."iso3",
  "name" = EXCLUDED."name",
  "dial_code" = EXCLUDED."dial_code",
  "region" = EXCLUDED."region",
  "is_active" = TRUE,
  "updated_at" = NOW();
