ALTER TABLE "customers" DROP CONSTRAINT "customers_store_bal_non_neg";--> statement-breakpoint
ALTER TABLE "customers" DROP CONSTRAINT "customers_aarat_bal_non_neg";--> statement-breakpoint
ALTER TABLE "customers" ALTER COLUMN "phone" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "aarat_sales" ADD COLUMN "shipping_fee" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "aarat_sales" ADD COLUMN "advance_applied" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sales" ADD COLUMN "shipping_fee" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sales" ADD COLUMN "advance_applied" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "aarat_sales" ADD CONSTRAINT "aarat_sale_ship_non_neg" CHECK ("aarat_sales"."shipping_fee" >= 0);--> statement-breakpoint
ALTER TABLE "aarat_sales" ADD CONSTRAINT "aarat_sale_adv_non_neg" CHECK ("aarat_sales"."advance_applied" >= 0);--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sale_ship_non_neg" CHECK ("store_sales"."shipping_fee" >= 0);--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sale_adv_non_neg" CHECK ("store_sales"."advance_applied" >= 0);