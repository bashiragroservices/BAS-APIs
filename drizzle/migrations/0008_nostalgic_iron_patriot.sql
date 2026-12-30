ALTER TABLE "store_sales" ADD COLUMN "cash_given" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sales" ADD COLUMN "cash_given_notes" varchar(240);--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sale_cash_given_non_neg" CHECK ("store_sales"."cash_given" >= 0);