ALTER TABLE "phone_numbers"
ADD COLUMN "rent_price_60_usdt" text DEFAULT '0.00' NOT NULL;
--> statement-breakpoint
ALTER TABLE "phone_numbers"
ADD COLUMN "rent_price_365_usdt" text DEFAULT '0.00' NOT NULL;
--> statement-breakpoint
UPDATE "phone_numbers"
SET
  "rent_price_60_usdt" = (("price_usdt"::numeric * 2)::numeric(12, 2))::text,
  "rent_price_365_usdt" = (("price_usdt"::numeric * 365 / 30)::numeric(12, 2))::text
WHERE "number_type" = 'rent'
  AND "price_usdt" ~ '^\d+(\.\d+)?$'
  AND "rent_price_60_usdt" = '0.00'
  AND "rent_price_365_usdt" = '0.00';
