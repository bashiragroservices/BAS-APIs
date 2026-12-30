ALTER TABLE "store_sales" ADD COLUMN "buyer_type" varchar(16) DEFAULT 'customer' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sales" ADD COLUMN "farmer_id" uuid;--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sales_farmer_id_aarat_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."aarat_farmers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_sale_farmer_idx" ON "store_sales" USING btree ("farmer_id");--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sale_buyer_type_check" CHECK ("store_sales"."buyer_type" IN ('customer', 'farmer', 'walk_in'));