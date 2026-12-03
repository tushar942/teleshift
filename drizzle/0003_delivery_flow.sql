ALTER TABLE "orders"
ADD COLUMN "rental_price_usdt" text DEFAULT '0.00' NOT NULL;
--> statement-breakpoint
ALTER TABLE "orders"
ADD COLUMN "delivery_api_token" text;
--> statement-breakpoint
ALTER TABLE "orders"
ADD COLUMN "delivered_at" timestamp;
--> statement-breakpoint
ALTER TABLE "orders"
ADD COLUMN "expires_at" timestamp;
--> statement-breakpoint
UPDATE "orders"
SET "rental_price_usdt" = "phone_numbers"."price_usdt"
FROM "phone_numbers"
WHERE "orders"."phone_number_id" = "phone_numbers"."id"
  AND "orders"."rental_price_usdt" = '0.00';
