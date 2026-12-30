ALTER TABLE "store_sales" DROP CONSTRAINT "store_sale_buyer_type_check";--> statement-breakpoint
UPDATE "store_sales" SET "buyer_type" = 'walkin' WHERE "is_walk_in" = true AND "buyer_type" <> 'walkin';--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sale_buyer_type_check" CHECK ("store_sales"."buyer_type" IN ('customer', 'walkin', 'farmer'));