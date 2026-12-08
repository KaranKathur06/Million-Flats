CREATE TABLE IF NOT EXISTS "buyers" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "preferred_locations" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "budget_range" TEXT,
  "property_type" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "buyers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "buyers_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "buyers_user_id_key"
  ON "buyers"("user_id");
