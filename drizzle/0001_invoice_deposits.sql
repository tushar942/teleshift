ALTER TABLE "payments"
ADD COLUMN "fee_percent" real DEFAULT 0.02 NOT NULL;
--> statement-breakpoint
ALTER TABLE "payments"
ADD COLUMN "fee_amount" real DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "payments"
ADD COLUMN "invoice_amount" real DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "payments"
ADD COLUMN "invoice_id" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "payments"
ADD COLUMN "invoice_url" text;
--> statement-breakpoint
UPDATE "payments"
SET
  "fee_amount" = 0,
  "invoice_amount" = "amount",
  "invoice_id" = COALESCE("payment_id", '');
