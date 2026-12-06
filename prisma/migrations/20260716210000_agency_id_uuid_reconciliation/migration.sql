DO $$
DECLARE
  agency_id_data_type TEXT;
BEGIN
  SELECT data_type
  INTO agency_id_data_type
  FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'agents'
    AND column_name = 'agency_id';

  IF agency_id_data_type IS NULL THEN
    ALTER TABLE "agents" ADD COLUMN "agency_id" UUID;
  ELSIF agency_id_data_type IN ('text', 'character varying') THEN
    IF EXISTS (
      SELECT 1
      FROM "agents"
      WHERE "agency_id" IS NOT NULL
        AND "agency_id" !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    ) THEN
      RAISE EXCEPTION 'Cannot convert agents.agency_id to UUID: invalid existing values must be reviewed';
    END IF;

    ALTER TABLE "agents"
      ALTER COLUMN "agency_id" TYPE UUID
      USING "agency_id"::UUID;
  ELSIF agency_id_data_type <> 'uuid' THEN
    RAISE EXCEPTION 'Cannot reconcile agents.agency_id: expected TEXT or UUID, found %', agency_id_data_type;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "agents" AS agent
    LEFT JOIN "agencies" AS agency ON agency."id" = agent."agency_id"
    WHERE agent."agency_id" IS NOT NULL
      AND agency."id" IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot add agents.agency_id foreign key: existing values do not match agencies.id';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'agents_agency_id_fkey'
      AND conrelid = 'public.agents'::regclass
  ) THEN
    ALTER TABLE "agents"
      ADD CONSTRAINT "agents_agency_id_fkey"
      FOREIGN KEY ("agency_id") REFERENCES "agencies"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "agents_agency_id_idx" ON "agents"("agency_id");
