ALTER TABLE "aarat_customer_payments" ALTER COLUMN "customer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "aarat_sales" ALTER COLUMN "customer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "aarat_sales" ALTER COLUMN "customer_phone" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "store_customer_payments" ALTER COLUMN "customer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sales" ALTER COLUMN "customer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sales" ALTER COLUMN "customer_phone" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "aarat_sales" ADD COLUMN "is_walk_in" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sales" ADD COLUMN "is_walk_in" boolean DEFAULT false NOT NULL;