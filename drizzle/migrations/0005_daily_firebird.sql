CREATE TABLE "aarat_farmer_advance_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"advance_id" uuid NOT NULL,
	"source" varchar(12) DEFAULT 'store' NOT NULL,
	"product_id" uuid,
	"product_code" varchar(32) DEFAULT '' NOT NULL,
	"item_name" varchar(160) NOT NULL,
	"category" varchar(40) DEFAULT 'Other' NOT NULL,
	"packing" varchar(60) DEFAULT '' NOT NULL,
	"unit" varchar(24) DEFAULT 'Bag' NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"unit_rate" numeric(14, 2) NOT NULL,
	"line_total" numeric(14, 2) NOT NULL,
	CONSTRAINT "aarat_frm_adv_item_source_check" CHECK ("aarat_farmer_advance_items"."source" IN ('store', 'manual')),
	CONSTRAINT "aarat_frm_adv_item_qty_pos" CHECK ("aarat_farmer_advance_items"."qty" > 0),
	CONSTRAINT "aarat_frm_adv_item_rate_non_neg" CHECK ("aarat_farmer_advance_items"."unit_rate" >= 0),
	CONSTRAINT "aarat_frm_adv_item_total_non_neg" CHECK ("aarat_farmer_advance_items"."line_total" >= 0)
);
--> statement-breakpoint
CREATE TABLE "aarat_farmer_advances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"advance_no" varchar(32) NOT NULL,
	"farmer_id" uuid NOT NULL,
	"advance_date" date NOT NULL,
	"advance_type" varchar(24) NOT NULL,
	"season_label" varchar(80) DEFAULT '' NOT NULL,
	"cash_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"items_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"total_amount" numeric(14, 2) NOT NULL,
	"payment_method" varchar(40),
	"reference" varchar(120) DEFAULT '' NOT NULL,
	"notes" text,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_farmer_advances_advance_no_unique" UNIQUE("advance_no"),
	CONSTRAINT "aarat_frm_adv_type_check" CHECK ("aarat_farmer_advances"."advance_type" IN ('Cash', 'Store Items', 'Mixed', 'Cash Recovery')),
	CONSTRAINT "aarat_frm_adv_cash_non_neg" CHECK ("aarat_farmer_advances"."cash_amount" >= 0),
	CONSTRAINT "aarat_frm_adv_items_non_neg" CHECK ("aarat_farmer_advances"."items_amount" >= 0),
	CONSTRAINT "aarat_frm_adv_total_pos" CHECK ("aarat_farmer_advances"."total_amount" > 0)
);
--> statement-breakpoint
ALTER TABLE "aarat_farmers" DROP CONSTRAINT "aarat_farmers_pay_non_neg";--> statement-breakpoint
ALTER TABLE "aarat_purchases" DROP CONSTRAINT "aarat_pur_paid_lte_net";--> statement-breakpoint
ALTER TABLE "store_stock_movements" DROP CONSTRAINT "store_mov_type_check";--> statement-breakpoint
ALTER TABLE "store_sale_items" ALTER COLUMN "product_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sale_items" ALTER COLUMN "qty" SET DATA TYPE numeric(14, 4);--> statement-breakpoint
ALTER TABLE "aarat_purchases" ADD COLUMN "advance_adjusted" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sale_items" ADD COLUMN "item_source" varchar(12) DEFAULT 'store' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sale_items" ADD COLUMN "commodity_id" uuid;--> statement-breakpoint
ALTER TABLE "store_sale_items" ADD COLUMN "commodity_code" varchar(32);--> statement-breakpoint
ALTER TABLE "store_sale_items" ADD COLUMN "qty_in_mann" numeric(14, 4);--> statement-breakpoint
ALTER TABLE "store_sales" ADD COLUMN "sale_division" varchar(16) DEFAULT 'store' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sales" ADD COLUMN "store_portion" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_sales" ADD COLUMN "aarat_portion" numeric(14, 2) DEFAULT '0.00' NOT NULL;--> statement-breakpoint
ALTER TABLE "aarat_farmer_advance_items" ADD CONSTRAINT "aarat_farmer_advance_items_advance_id_aarat_farmer_advances_id_fk" FOREIGN KEY ("advance_id") REFERENCES "public"."aarat_farmer_advances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_farmer_advance_items" ADD CONSTRAINT "aarat_farmer_advance_items_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_farmer_advances" ADD CONSTRAINT "aarat_farmer_advances_farmer_id_aarat_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."aarat_farmers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_farmer_advances" ADD CONSTRAINT "aarat_farmer_advances_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aarat_frm_adv_item_adv_idx" ON "aarat_farmer_advance_items" USING btree ("advance_id");--> statement-breakpoint
CREATE INDEX "aarat_frm_adv_item_prod_idx" ON "aarat_farmer_advance_items" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "aarat_frm_adv_farmer_idx" ON "aarat_farmer_advances" USING btree ("farmer_id","advance_date");--> statement-breakpoint
ALTER TABLE "store_sale_items" ADD CONSTRAINT "store_sale_items_commodity_id_aarat_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."aarat_commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "store_sale_items_cmd_idx" ON "store_sale_items" USING btree ("commodity_id");--> statement-breakpoint
ALTER TABLE "aarat_purchases" ADD CONSTRAINT "aarat_pur_adv_non_neg" CHECK ("aarat_purchases"."advance_adjusted" >= 0);--> statement-breakpoint
ALTER TABLE "aarat_purchases" ADD CONSTRAINT "aarat_pur_sett_lte_net" CHECK ("aarat_purchases"."paid_amount" + "aarat_purchases"."advance_adjusted" <= "aarat_purchases"."net_payable");--> statement-breakpoint
ALTER TABLE "store_sale_items" ADD CONSTRAINT "store_sale_item_source_check" CHECK ("store_sale_items"."item_source" IN ('store', 'aarat'));--> statement-breakpoint
ALTER TABLE "store_sale_items" ADD CONSTRAINT "store_sale_item_ref_check" CHECK (("store_sale_items"."item_source" = 'store' AND "store_sale_items"."product_id" IS NOT NULL) OR ("store_sale_items"."item_source" = 'aarat' AND "store_sale_items"."commodity_id" IS NOT NULL AND "store_sale_items"."unit" IN ('Mann', 'kg')));--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sale_div_check" CHECK ("store_sales"."sale_division" IN ('store', 'aarat', 'mixed'));--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sale_store_portion_non_neg" CHECK ("store_sales"."store_portion" >= 0);--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sale_aarat_portion_non_neg" CHECK ("store_sales"."aarat_portion" >= 0);--> statement-breakpoint
ALTER TABLE "store_stock_movements" ADD CONSTRAINT "store_mov_type_check" CHECK ("store_stock_movements"."type" IN ('Purchase', 'Sale', 'Adjustment', 'Reversal', 'Opening', 'Payroll', 'Aarat Advance'));
--> statement-breakpoint
UPDATE "store_sales"
SET "store_portion" = "total_amount", "aarat_portion" = '0.00'
WHERE "sale_division" = 'store' AND "store_portion" = 0 AND "total_amount" > 0;
--> statement-breakpoint
INSERT INTO "store_sales" (
	"sale_no", "sale_date", "is_walk_in", "customer_id", "customer_code", "customer_name", "customer_phone",
	"items_count", "subtotal", "discount", "shipping_fee", "total_amount",
	"sale_division", "store_portion", "aarat_portion",
	"advance_applied", "received_amount", "status", "dispatch_ref", "notes",
	"posted_at", "reversed_at", "reversal_reason", "created_by_user_id", "created_at", "updated_at"
)
SELECT
	a."sale_no", a."sale_date", a."is_walk_in", a."customer_id", a."customer_code", a."customer_name", a."customer_phone",
	1, ROUND(a."qty" * a."rate_per_unit", 2), a."discount", a."shipping_fee", a."total_amount",
	'aarat', '0.00', a."total_amount",
	a."advance_applied", a."received_amount", a."status", a."dispatch_ref", a."notes",
	a."posted_at", a."reversed_at", a."reversal_reason", a."created_by_user_id", a."created_at", a."updated_at"
FROM "aarat_sales" a
ON CONFLICT ("sale_no") DO NOTHING;
--> statement-breakpoint
INSERT INTO "store_sale_items" (
	"sale_id", "item_source", "product_id", "product_code", "commodity_id", "commodity_code",
	"product_name", "category", "packing", "unit", "qty", "qty_in_mann", "rate", "discount", "line_total"
)
SELECT
	s."id", 'aarat', NULL, a."commodity_code", a."commodity_id", a."commodity_code",
	a."commodity_name", COALESCE(c."category", 'Aarat Crop'), 'Grain / Crop', a."unit", a."qty", a."qty_in_mann",
	a."rate_per_unit", a."discount", GREATEST(0, ROUND(a."qty" * a."rate_per_unit", 2) - a."discount")
FROM "aarat_sales" a
JOIN "store_sales" s ON s."sale_no" = a."sale_no"
LEFT JOIN "aarat_commodities" c ON c."id" = a."commodity_id"
WHERE NOT EXISTS (
	SELECT 1 FROM "store_sale_items" si WHERE si."sale_id" = s."id"
);
--> statement-breakpoint
INSERT INTO "store_customer_payments" (
	"payment_no", "customer_id", "sale_id", "payment_date", "amount", "method", "reference", "notes",
	"recorded_by_user_id", "recorded_by_name", "created_at"
)
SELECT
	CASE
		WHEN EXISTS (SELECT 1 FROM "store_customer_payments" sp WHERE sp."payment_no" = p."payment_no")
		THEN 'AAR-' || p."payment_no"
		ELSE p."payment_no"
	END,
	p."customer_id", s."id", p."payment_date", p."amount", p."method", p."reference", p."notes",
	p."recorded_by_user_id", p."recorded_by_name", p."created_at"
FROM "aarat_customer_payments" p
JOIN "aarat_sales" a ON a."id" = p."sale_id"
JOIN "store_sales" s ON s."sale_no" = a."sale_no"
WHERE NOT EXISTS (
	SELECT 1 FROM "store_customer_payments" sp WHERE sp."sale_id" = s."id" AND sp."payment_date" = p."payment_date" AND sp."amount" = p."amount"
);