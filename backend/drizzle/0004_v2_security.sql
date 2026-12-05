-- BTCVS v2 migration. Idempotent: safe on a fresh database and on one where cohort_codes / registrar_otps
-- were created earlier with `drizzle-kit push` (they were never part of the migration history).
CREATE TABLE IF NOT EXISTS "cohort_codes" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"registrar_address" text NOT NULL,
	"university_id" integer NOT NULL,
	"cohort_name" text NOT NULL,
	"max_uses" integer,
	"current_uses" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "cohort_codes_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "registrar_otps" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"otp_hash" text NOT NULL,
	"registrar_address" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"is_used" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
ALTER TABLE "registrar_otps" ADD COLUMN IF NOT EXISTS "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Old OTP hashes were unkeyed keccak256 values; invalidate them.
UPDATE "registrar_otps" SET "is_used" = true WHERE "is_used" = false;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "registry_registrars" (
	"id" serial PRIMARY KEY NOT NULL,
	"registry_addr" text NOT NULL,
	"account" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	CONSTRAINT "registry_registrar_uniq" UNIQUE("registry_addr","account")
);
--> statement-breakpoint
ALTER TABLE "ipfs_uploads" ADD COLUMN IF NOT EXISTS "student_wallet" text;--> statement-breakpoint
ALTER TABLE "ipfs_uploads" ADD COLUMN IF NOT EXISTS "holder_salt" text;--> statement-breakpoint
ALTER TABLE "ipfs_uploads" ADD COLUMN IF NOT EXISTS "registry_addr" text;--> statement-breakpoint
ALTER TABLE "ipfs_uploads" ADD COLUMN IF NOT EXISTS "encrypted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "transcripts" ADD COLUMN IF NOT EXISTS "superseded_by" text;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "cohort_codes" ADD CONSTRAINT "cohort_codes_university_id_universities_university_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("university_id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
