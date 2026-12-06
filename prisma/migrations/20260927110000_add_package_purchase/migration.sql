DO $$ BEGIN
  CREATE TYPE "PackageAudience" AS ENUM ('DEVELOPERS', 'AGENCIES', 'AGENTS', 'ECOSYSTEM_PARTNERS');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "PackagePurchaseStatus" AS ENUM ('PENDING', 'PAID', 'FAILED', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "PackageEntitlementStatus" AS ENUM ('ACTIVE', 'REVOKED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "package_purchases" (
  "id" TEXT NOT NULL,
  "package_id" TEXT NOT NULL,
  "package_name" TEXT NOT NULL,
  "audience" "PackageAudience" NOT NULL,
  "purchaser_name" TEXT NOT NULL,
  "purchaser_email" TEXT NOT NULL,
  "user_id" TEXT,
  "price" INTEGER NOT NULL,
  "tax_amount" INTEGER NOT NULL DEFAULT 0,
  "total_amount" INTEGER NOT NULL,
  "tax_rate_bps" INTEGER NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "status" "PackagePurchaseStatus" NOT NULL DEFAULT 'PENDING',
  "razorpay_order_id" TEXT,
  "razorpay_payment_id" TEXT,
  "razorpay_signature" TEXT,
  "idempotency_key" TEXT NOT NULL,
  "order_lease_until" TIMESTAMP(3),
  "notes" JSONB,
  "paid_at" TIMESTAMP(3),
  "claimed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "package_purchases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "package_purchases_razorpay_order_id_key" ON "package_purchases"("razorpay_order_id");
CREATE UNIQUE INDEX IF NOT EXISTS "package_purchases_razorpay_payment_id_key" ON "package_purchases"("razorpay_payment_id");
CREATE UNIQUE INDEX IF NOT EXISTS "package_purchases_idempotency_key_key" ON "package_purchases"("idempotency_key");
CREATE INDEX IF NOT EXISTS "package_purchases_purchaser_email_idx" ON "package_purchases"("purchaser_email");
CREATE INDEX IF NOT EXISTS "package_purchases_user_id_idx" ON "package_purchases"("user_id");
CREATE INDEX IF NOT EXISTS "package_purchases_audience_status_idx" ON "package_purchases"("audience", "status");
CREATE INDEX IF NOT EXISTS "package_purchases_created_at_idx" ON "package_purchases"("created_at");

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'package_purchases_user_id_fkey'
      AND conrelid = 'public.package_purchases'::regclass
  ) THEN
    ALTER TABLE "package_purchases"
      ADD CONSTRAINT "package_purchases_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "package_entitlements" (
  "id" TEXT NOT NULL,
  "purchase_id" TEXT NOT NULL,
  "package_id" TEXT NOT NULL,
  "package_name" TEXT NOT NULL,
  "audience" "PackageAudience" NOT NULL,
  "purchaser_email" TEXT NOT NULL,
  "user_id" TEXT,
  "status" "PackageEntitlementStatus" NOT NULL DEFAULT 'ACTIVE',
  "activated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "claimed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "package_entitlements_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "package_entitlements_purchase_id_key" ON "package_entitlements"("purchase_id");
CREATE INDEX IF NOT EXISTS "package_entitlements_user_id_status_idx" ON "package_entitlements"("user_id", "status");
CREATE INDEX IF NOT EXISTS "package_entitlements_purchaser_email_status_idx" ON "package_entitlements"("purchaser_email", "status");

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'package_entitlements_purchase_id_fkey'
      AND conrelid = 'public.package_entitlements'::regclass
  ) THEN
    ALTER TABLE "package_entitlements"
      ADD CONSTRAINT "package_entitlements_purchase_id_fkey"
      FOREIGN KEY ("purchase_id") REFERENCES "package_purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'package_entitlements_user_id_fkey'
      AND conrelid = 'public.package_entitlements'::regclass
  ) THEN
    ALTER TABLE "package_entitlements"
      ADD CONSTRAINT "package_entitlements_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "payment_webhooks" (
  "id" TEXT NOT NULL,
  "payment_id" TEXT,
  "razorpay_event_id" TEXT,
  "event_type" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "signature" TEXT,
  "processed" BOOLEAN NOT NULL DEFAULT false,
  "processed_at" TIMESTAMP(3),
  "processing_error" TEXT,
  "retry_count" INTEGER NOT NULL DEFAULT 0,
  "idempotency_key" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payment_webhooks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payment_webhooks_razorpay_event_id_key"
  ON "payment_webhooks"("razorpay_event_id");
CREATE UNIQUE INDEX IF NOT EXISTS "payment_webhooks_idempotency_key_key"
  ON "payment_webhooks"("idempotency_key");
CREATE INDEX IF NOT EXISTS "payment_webhooks_event_type_idx"
  ON "payment_webhooks"("event_type");
CREATE INDEX IF NOT EXISTS "payment_webhooks_processed_idx"
  ON "payment_webhooks"("processed");
CREATE INDEX IF NOT EXISTS "payment_webhooks_created_at_idx"
  ON "payment_webhooks"("created_at");

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'payment_webhooks_payment_id_fkey'
      AND conrelid = 'public.payment_webhooks'::regclass
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'payments'
        AND column_name = 'id'
        AND data_type = 'text'
    ) THEN
      ALTER TABLE "payment_webhooks"
        ADD CONSTRAINT "payment_webhooks_payment_id_fkey"
        FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    ELSE
      RAISE WARNING 'Skipping payment_webhooks_payment_id_fkey: public.payments(id) is missing or is not text';
    END IF;
  END IF;
END $$;

ALTER TABLE "payment_webhooks"
  ADD COLUMN IF NOT EXISTS "package_purchase_id" TEXT;
CREATE INDEX IF NOT EXISTS "payment_webhooks_package_purchase_id_idx"
  ON "payment_webhooks"("package_purchase_id");
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'payment_webhooks_package_purchase_id_fkey'
      AND conrelid = 'public.payment_webhooks'::regclass
  ) THEN
    ALTER TABLE "payment_webhooks"
      ADD CONSTRAINT "payment_webhooks_package_purchase_id_fkey"
      FOREIGN KEY ("package_purchase_id") REFERENCES "package_purchases"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
