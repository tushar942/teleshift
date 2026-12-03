ALTER TABLE "phone_numbers"
ALTER COLUMN "api_token" SET DEFAULT '';
--> statement-breakpoint
ALTER TABLE "phone_numbers"
ADD COLUMN "number_type" text DEFAULT 'sale' NOT NULL;
