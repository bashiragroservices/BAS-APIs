CREATE TABLE "aarat_commodities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" varchar(140) NOT NULL,
	"variety" varchar(140) NOT NULL,
	"category" varchar(40) NOT NULL,
	"kg_per_mann" numeric(10, 3) DEFAULT '40.000' NOT NULL,
	"avail_mann" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"min_alert_mann" numeric(14, 4) DEFAULT '0.0000' NOT NULL,
	"avg_rate_per_mann" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"ref_sale_rate_per_mann" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"description" text,
	"status" varchar(16) DEFAULT 'Active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_commodities_code_unique" UNIQUE("code"),
	CONSTRAINT "aarat_cmd_kg_mann_pos" CHECK ("aarat_commodities"."kg_per_mann" > 0),
	CONSTRAINT "aarat_cmd_avail_non_neg" CHECK ("aarat_commodities"."avail_mann" >= 0),
	CONSTRAINT "aarat_cmd_min_non_neg" CHECK ("aarat_commodities"."min_alert_mann" >= 0),
	CONSTRAINT "aarat_cmd_status_check" CHECK ("aarat_commodities"."status" IN ('Active', 'Inactive'))
);
--> statement-breakpoint
CREATE TABLE "aarat_commodity_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"movement_no" varchar(32) NOT NULL,
	"commodity_id" uuid NOT NULL,
	"commodity_code" varchar(32) NOT NULL,
	"movement_date" date NOT NULL,
	"reference_no" varchar(40) NOT NULL,
	"type" varchar(24) NOT NULL,
	"party_or_description" varchar(240) NOT NULL,
	"qty_change_mann" numeric(14, 4) NOT NULL,
	"balance_after_mann" numeric(14, 4) NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_commodity_movements_movement_no_unique" UNIQUE("movement_no"),
	CONSTRAINT "aarat_mov_bal_non_neg" CHECK ("aarat_commodity_movements"."balance_after_mann" >= 0),
	CONSTRAINT "aarat_mov_type_check" CHECK ("aarat_commodity_movements"."type" IN ('Aarat Purchase', 'Aarat Sale', 'Adjustment', 'Reversal', 'Opening'))
);
--> statement-breakpoint
CREATE TABLE "aarat_customer_khata_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"entry_date" date NOT NULL,
	"reference_no" varchar(40) NOT NULL,
	"entry_type" varchar(24) NOT NULL,
	"description" varchar(240) NOT NULL,
	"debit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"credit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"running_balance" numeric(14, 2) NOT NULL,
	"method" varchar(40),
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_cust_khata_debit_non_neg" CHECK ("aarat_customer_khata_entries"."debit" >= 0),
	CONSTRAINT "aarat_cust_khata_credit_non_neg" CHECK ("aarat_customer_khata_entries"."credit" >= 0)
);
--> statement-breakpoint
CREATE TABLE "aarat_customer_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_no" varchar(32) NOT NULL,
	"customer_id" uuid NOT NULL,
	"sale_id" uuid,
	"payment_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" varchar(40) NOT NULL,
	"reference" varchar(120) DEFAULT '' NOT NULL,
	"notes" text,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_customer_payments_payment_no_unique" UNIQUE("payment_no"),
	CONSTRAINT "aarat_cust_pay_pos" CHECK ("aarat_customer_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "aarat_farmer_khata_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"farmer_id" uuid NOT NULL,
	"entry_date" date NOT NULL,
	"reference_no" varchar(40) NOT NULL,
	"entry_type" varchar(24) NOT NULL,
	"description" varchar(240) NOT NULL,
	"deductions" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"debit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"credit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"running_balance" numeric(14, 2) NOT NULL,
	"method" varchar(40),
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_frm_khata_debit_non_neg" CHECK ("aarat_farmer_khata_entries"."debit" >= 0),
	CONSTRAINT "aarat_frm_khata_credit_non_neg" CHECK ("aarat_farmer_khata_entries"."credit" >= 0)
);
--> statement-breakpoint
CREATE TABLE "aarat_farmer_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_no" varchar(32) NOT NULL,
	"farmer_id" uuid NOT NULL,
	"purchase_id" uuid,
	"payment_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" varchar(40) NOT NULL,
	"reference" varchar(120) DEFAULT '' NOT NULL,
	"notes" text,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_farmer_payments_payment_no_unique" UNIQUE("payment_no"),
	CONSTRAINT "aarat_frm_pay_pos" CHECK ("aarat_farmer_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "aarat_farmers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(24) NOT NULL,
	"initials" varchar(8) NOT NULL,
	"name" varchar(140) NOT NULL,
	"father_name" varchar(140),
	"cnic" varchar(24),
	"phone" varchar(30) NOT NULL,
	"village" varchar(180) NOT NULL,
	"tehsil" varchar(120),
	"opening_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"current_payable" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"last_purchase_date" timestamp with time zone,
	"status" varchar(16) DEFAULT 'Active' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_farmers_code_unique" UNIQUE("code"),
	CONSTRAINT "aarat_farmers_open_non_neg" CHECK ("aarat_farmers"."opening_balance" >= 0),
	CONSTRAINT "aarat_farmers_pay_non_neg" CHECK ("aarat_farmers"."current_payable" >= 0),
	CONSTRAINT "aarat_farmers_status_check" CHECK ("aarat_farmers"."status" IN ('Active', 'Inactive'))
);
--> statement-breakpoint
CREATE TABLE "aarat_purchase_deductions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purchase_id" uuid NOT NULL,
	"type" varchar(80) NOT NULL,
	"description" varchar(240) DEFAULT '' NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	CONSTRAINT "aarat_ded_non_neg" CHECK ("aarat_purchase_deductions"."amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "aarat_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purchase_no" varchar(32) NOT NULL,
	"purchase_date" date NOT NULL,
	"farmer_id" uuid NOT NULL,
	"farmer_code" varchar(24) NOT NULL,
	"farmer_name" varchar(140) NOT NULL,
	"village" varchar(180) NOT NULL,
	"phone" varchar(30) NOT NULL,
	"commodity_id" uuid NOT NULL,
	"commodity_code" varchar(32) NOT NULL,
	"commodity_name" varchar(140) NOT NULL,
	"gross_weight_kg" numeric(14, 3) NOT NULL,
	"bardana_kg" numeric(14, 3) DEFAULT '0.000' NOT NULL,
	"net_weight_kg" numeric(14, 3) NOT NULL,
	"kg_per_mann" numeric(10, 3) DEFAULT '40.000' NOT NULL,
	"rate_per_40kg" numeric(14, 2) NOT NULL,
	"gross_amount" numeric(14, 2) NOT NULL,
	"total_deductions" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"net_payable" numeric(14, 2) NOT NULL,
	"paid_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"status" varchar(16) DEFAULT 'Draft' NOT NULL,
	"vehicle_ref" varchar(80),
	"lot_ref" varchar(80),
	"notes" text,
	"posted_at" timestamp with time zone,
	"reversed_at" timestamp with time zone,
	"reversal_reason" text,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_purchases_purchase_no_unique" UNIQUE("purchase_no"),
	CONSTRAINT "aarat_pur_gross_wt_pos" CHECK ("aarat_purchases"."gross_weight_kg" > 0),
	CONSTRAINT "aarat_pur_bardana_non_neg" CHECK ("aarat_purchases"."bardana_kg" >= 0),
	CONSTRAINT "aarat_pur_net_wt_pos" CHECK ("aarat_purchases"."net_weight_kg" > 0),
	CONSTRAINT "aarat_pur_net_pay_non_neg" CHECK ("aarat_purchases"."net_payable" >= 0),
	CONSTRAINT "aarat_pur_paid_non_neg" CHECK ("aarat_purchases"."paid_amount" >= 0),
	CONSTRAINT "aarat_pur_paid_lte_net" CHECK ("aarat_purchases"."paid_amount" <= "aarat_purchases"."net_payable"),
	CONSTRAINT "aarat_pur_status_check" CHECK ("aarat_purchases"."status" IN ('Draft', 'Posted', 'Reversed'))
);
--> statement-breakpoint
CREATE TABLE "aarat_sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_no" varchar(32) NOT NULL,
	"sale_date" date NOT NULL,
	"customer_id" uuid NOT NULL,
	"customer_code" varchar(24) NOT NULL,
	"customer_name" varchar(140) NOT NULL,
	"customer_phone" varchar(30) NOT NULL,
	"commodity_id" uuid NOT NULL,
	"commodity_code" varchar(32) NOT NULL,
	"commodity_name" varchar(140) NOT NULL,
	"qty" numeric(14, 4) NOT NULL,
	"unit" varchar(12) NOT NULL,
	"qty_in_mann" numeric(14, 4) NOT NULL,
	"rate_per_unit" numeric(14, 2) NOT NULL,
	"discount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"total_amount" numeric(14, 2) NOT NULL,
	"received_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"status" varchar(16) DEFAULT 'Draft' NOT NULL,
	"dispatch_ref" varchar(120),
	"notes" text,
	"posted_at" timestamp with time zone,
	"reversed_at" timestamp with time zone,
	"reversal_reason" text,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aarat_sales_sale_no_unique" UNIQUE("sale_no"),
	CONSTRAINT "aarat_sale_qty_pos" CHECK ("aarat_sales"."qty" > 0),
	CONSTRAINT "aarat_sale_unit_check" CHECK ("aarat_sales"."unit" IN ('Mann', 'kg')),
	CONSTRAINT "aarat_sale_total_non_neg" CHECK ("aarat_sales"."total_amount" >= 0),
	CONSTRAINT "aarat_sale_rec_non_neg" CHECK ("aarat_sales"."received_amount" >= 0),
	CONSTRAINT "aarat_sale_rec_lte_total" CHECK ("aarat_sales"."received_amount" <= "aarat_sales"."total_amount"),
	CONSTRAINT "aarat_sale_status_check" CHECK ("aarat_sales"."status" IN ('Draft', 'Posted', 'Reversed'))
);
--> statement-breakpoint
CREATE TABLE "attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entity_type" varchar(50) NOT NULL,
	"entity_id" uuid NOT NULL,
	"uploaded_by_user_id" uuid NOT NULL,
	"object_key" text NOT NULL,
	"file_name" varchar(255) NOT NULL,
	"mime_type" varchar(100) NOT NULL,
	"size_bytes" integer NOT NULL,
	"checksum_sha256" varchar(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "attachments_object_key_unique" UNIQUE("object_key"),
	CONSTRAINT "attachments_size_pos_check" CHECK ("attachments"."size_bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "document_sequences" (
	"prefix" varchar(16) PRIMARY KEY NOT NULL,
	"last_value" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "doc_seq_non_neg_check" CHECK ("document_sequences"."last_value" >= 0)
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"key" varchar(128) PRIMARY KEY NOT NULL,
	"route" varchar(160) NOT NULL,
	"user_id" uuid NOT NULL,
	"request_hash" varchar(64) NOT NULL,
	"status_code" integer NOT NULL,
	"response_body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(160) NOT NULL,
	"description" text NOT NULL,
	"tone" varchar(20) DEFAULT 'secondary' NOT NULL,
	"target_route" varchar(160) NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"family_id" uuid NOT NULL,
	"replaced_by_session_id" uuid,
	"is_revoked" boolean DEFAULT false NOT NULL,
	"revoked_reason" varchar(120),
	"revoked_at" timestamp with time zone,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" varchar(64),
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"identity" varchar(180) NOT NULL,
	"role" varchar(20) DEFAULT 'Owner' NOT NULL,
	"password_hash" text NOT NULL,
	"avatar_url" text,
	"branch_name" varchar(160) DEFAULT 'Main Mandi Branch — Okara' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_identity_unique" UNIQUE("identity"),
	CONSTRAINT "users_role_check" CHECK ("users"."role" = 'Owner')
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(24) NOT NULL,
	"initials" varchar(8) NOT NULL,
	"name" varchar(140) NOT NULL,
	"phone" varchar(30) NOT NULL,
	"address" varchar(240) DEFAULT '' NOT NULL,
	"opening_store_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"opening_aarat_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"store_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"aarat_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"last_tx_date" timestamp with time zone,
	"status" varchar(16) DEFAULT 'Active' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customers_code_unique" UNIQUE("code"),
	CONSTRAINT "customers_store_bal_non_neg" CHECK ("customers"."store_balance" >= 0),
	CONSTRAINT "customers_aarat_bal_non_neg" CHECK ("customers"."aarat_balance" >= 0),
	CONSTRAINT "customers_open_store_non_neg" CHECK ("customers"."opening_store_balance" >= 0),
	CONSTRAINT "customers_open_aarat_non_neg" CHECK ("customers"."opening_aarat_balance" >= 0),
	CONSTRAINT "customers_status_check" CHECK ("customers"."status" IN ('Active', 'Inactive'))
);
--> statement-breakpoint
CREATE TABLE "store_customer_khata_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" uuid NOT NULL,
	"entry_date" date NOT NULL,
	"reference_no" varchar(40) NOT NULL,
	"entry_type" varchar(24) NOT NULL,
	"description" varchar(240) NOT NULL,
	"debit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"credit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"running_balance" numeric(14, 2) NOT NULL,
	"method" varchar(40),
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_cust_khata_debit_non_neg" CHECK ("store_customer_khata_entries"."debit" >= 0),
	CONSTRAINT "store_cust_khata_credit_non_neg" CHECK ("store_customer_khata_entries"."credit" >= 0)
);
--> statement-breakpoint
CREATE TABLE "store_customer_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_no" varchar(32) NOT NULL,
	"customer_id" uuid NOT NULL,
	"sale_id" uuid,
	"payment_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" varchar(40) NOT NULL,
	"reference" varchar(120) DEFAULT '' NOT NULL,
	"notes" text,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_customer_payments_payment_no_unique" UNIQUE("payment_no"),
	CONSTRAINT "store_cust_pay_pos" CHECK ("store_customer_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "store_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" varchar(140) NOT NULL,
	"category" varchar(40) NOT NULL,
	"brand" varchar(100) NOT NULL,
	"packing" varchar(60) NOT NULL,
	"unit" varchar(24) NOT NULL,
	"available_qty" numeric(14, 3) DEFAULT '0.000' NOT NULL,
	"min_stock" numeric(14, 3) DEFAULT '0.000' NOT NULL,
	"purchase_price" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"sale_price" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"status" varchar(16) DEFAULT 'Active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_products_code_unique" UNIQUE("code"),
	CONSTRAINT "store_products_qty_non_neg" CHECK ("store_products"."available_qty" >= 0),
	CONSTRAINT "store_products_min_non_neg" CHECK ("store_products"."min_stock" >= 0),
	CONSTRAINT "store_products_pp_non_neg" CHECK ("store_products"."purchase_price" >= 0),
	CONSTRAINT "store_products_sp_non_neg" CHECK ("store_products"."sale_price" >= 0),
	CONSTRAINT "store_products_status_check" CHECK ("store_products"."status" IN ('Active', 'Inactive'))
);
--> statement-breakpoint
CREATE TABLE "store_purchase_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purchase_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"product_code" varchar(32) NOT NULL,
	"product_name" varchar(140) NOT NULL,
	"category" varchar(40) NOT NULL,
	"packing" varchar(60) NOT NULL,
	"unit" varchar(24) NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"rate" numeric(14, 2) NOT NULL,
	"line_total" numeric(14, 2) NOT NULL,
	CONSTRAINT "store_pur_item_qty_pos" CHECK ("store_purchase_items"."qty" > 0),
	CONSTRAINT "store_pur_item_rate_non_neg" CHECK ("store_purchase_items"."rate" >= 0)
);
--> statement-breakpoint
CREATE TABLE "store_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"purchase_no" varchar(32) NOT NULL,
	"purchase_date" date NOT NULL,
	"supplier_id" uuid NOT NULL,
	"supplier_code" varchar(24) NOT NULL,
	"supplier_name" varchar(140) NOT NULL,
	"supplier_phone" varchar(30) NOT NULL,
	"items_count" integer DEFAULT 0 NOT NULL,
	"subtotal" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"other_charges" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"total_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"paid_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"status" varchar(16) DEFAULT 'Draft' NOT NULL,
	"notes" text,
	"posted_at" timestamp with time zone,
	"reversed_at" timestamp with time zone,
	"reversal_reason" text,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_purchases_purchase_no_unique" UNIQUE("purchase_no"),
	CONSTRAINT "store_pur_total_non_neg" CHECK ("store_purchases"."total_amount" >= 0),
	CONSTRAINT "store_pur_paid_non_neg" CHECK ("store_purchases"."paid_amount" >= 0),
	CONSTRAINT "store_pur_paid_lte_total" CHECK ("store_purchases"."paid_amount" <= "store_purchases"."total_amount"),
	CONSTRAINT "store_pur_status_check" CHECK ("store_purchases"."status" IN ('Draft', 'Posted', 'Reversed'))
);
--> statement-breakpoint
CREATE TABLE "store_sale_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"product_code" varchar(32) NOT NULL,
	"product_name" varchar(140) NOT NULL,
	"category" varchar(40) NOT NULL,
	"packing" varchar(60) NOT NULL,
	"unit" varchar(24) NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"rate" numeric(14, 2) NOT NULL,
	"discount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"line_total" numeric(14, 2) NOT NULL,
	CONSTRAINT "store_sale_item_qty_pos" CHECK ("store_sale_items"."qty" > 0),
	CONSTRAINT "store_sale_item_rate_non_neg" CHECK ("store_sale_items"."rate" >= 0)
);
--> statement-breakpoint
CREATE TABLE "store_sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sale_no" varchar(32) NOT NULL,
	"sale_date" date NOT NULL,
	"customer_id" uuid NOT NULL,
	"customer_code" varchar(24) NOT NULL,
	"customer_name" varchar(140) NOT NULL,
	"customer_phone" varchar(30) NOT NULL,
	"items_count" integer DEFAULT 0 NOT NULL,
	"subtotal" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"discount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"total_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"received_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"status" varchar(16) DEFAULT 'Draft' NOT NULL,
	"dispatch_ref" varchar(120),
	"notes" text,
	"posted_at" timestamp with time zone,
	"reversed_at" timestamp with time zone,
	"reversal_reason" text,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_sales_sale_no_unique" UNIQUE("sale_no"),
	CONSTRAINT "store_sale_total_non_neg" CHECK ("store_sales"."total_amount" >= 0),
	CONSTRAINT "store_sale_rec_non_neg" CHECK ("store_sales"."received_amount" >= 0),
	CONSTRAINT "store_sale_rec_lte_total" CHECK ("store_sales"."received_amount" <= "store_sales"."total_amount"),
	CONSTRAINT "store_sale_status_check" CHECK ("store_sales"."status" IN ('Draft', 'Posted', 'Reversed'))
);
--> statement-breakpoint
CREATE TABLE "store_stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"movement_no" varchar(32) NOT NULL,
	"product_id" uuid NOT NULL,
	"product_code" varchar(32) NOT NULL,
	"movement_date" date NOT NULL,
	"reference_no" varchar(40) NOT NULL,
	"type" varchar(24) NOT NULL,
	"party_or_description" varchar(240) NOT NULL,
	"qty_in" numeric(14, 3) DEFAULT '0.000' NOT NULL,
	"qty_out" numeric(14, 3) DEFAULT '0.000' NOT NULL,
	"balance_after" numeric(14, 3) NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_stock_movements_movement_no_unique" UNIQUE("movement_no"),
	CONSTRAINT "store_mov_qty_in_non_neg" CHECK ("store_stock_movements"."qty_in" >= 0),
	CONSTRAINT "store_mov_qty_out_non_neg" CHECK ("store_stock_movements"."qty_out" >= 0),
	CONSTRAINT "store_mov_bal_non_neg" CHECK ("store_stock_movements"."balance_after" >= 0),
	CONSTRAINT "store_mov_type_check" CHECK ("store_stock_movements"."type" IN ('Purchase', 'Sale', 'Adjustment', 'Reversal', 'Opening'))
);
--> statement-breakpoint
CREATE TABLE "store_supplier_khata_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"supplier_id" uuid NOT NULL,
	"entry_date" date NOT NULL,
	"reference_no" varchar(40) NOT NULL,
	"entry_type" varchar(24) NOT NULL,
	"description" varchar(240) NOT NULL,
	"debit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"credit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"running_balance" numeric(14, 2) NOT NULL,
	"method" varchar(40),
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_sup_khata_debit_non_neg" CHECK ("store_supplier_khata_entries"."debit" >= 0),
	CONSTRAINT "store_sup_khata_credit_non_neg" CHECK ("store_supplier_khata_entries"."credit" >= 0)
);
--> statement-breakpoint
CREATE TABLE "store_supplier_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_no" varchar(32) NOT NULL,
	"supplier_id" uuid NOT NULL,
	"purchase_id" uuid,
	"payment_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" varchar(40) NOT NULL,
	"reference" varchar(120) DEFAULT '' NOT NULL,
	"notes" text,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_supplier_payments_payment_no_unique" UNIQUE("payment_no"),
	CONSTRAINT "store_sup_pay_pos" CHECK ("store_supplier_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "store_suppliers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(24) NOT NULL,
	"initials" varchar(8) NOT NULL,
	"name" varchar(140) NOT NULL,
	"contact_person" varchar(120),
	"phone" varchar(30) NOT NULL,
	"address" varchar(240) DEFAULT '' NOT NULL,
	"opening_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"current_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"last_tx_date" timestamp with time zone,
	"status" varchar(16) DEFAULT 'Active' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "store_suppliers_code_unique" UNIQUE("code"),
	CONSTRAINT "store_suppliers_open_non_neg" CHECK ("store_suppliers"."opening_balance" >= 0),
	CONSTRAINT "store_suppliers_cur_non_neg" CHECK ("store_suppliers"."current_balance" >= 0),
	CONSTRAINT "store_suppliers_status_check" CHECK ("store_suppliers"."status" IN ('Active', 'Inactive'))
);
--> statement-breakpoint
ALTER TABLE "aarat_commodity_movements" ADD CONSTRAINT "aarat_commodity_movements_commodity_id_aarat_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."aarat_commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_commodity_movements" ADD CONSTRAINT "aarat_commodity_movements_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_customer_khata_entries" ADD CONSTRAINT "aarat_customer_khata_entries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_customer_payments" ADD CONSTRAINT "aarat_customer_payments_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_customer_payments" ADD CONSTRAINT "aarat_customer_payments_sale_id_aarat_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."aarat_sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_customer_payments" ADD CONSTRAINT "aarat_customer_payments_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_farmer_khata_entries" ADD CONSTRAINT "aarat_farmer_khata_entries_farmer_id_aarat_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."aarat_farmers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_farmer_payments" ADD CONSTRAINT "aarat_farmer_payments_farmer_id_aarat_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."aarat_farmers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_farmer_payments" ADD CONSTRAINT "aarat_farmer_payments_purchase_id_aarat_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."aarat_purchases"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_farmer_payments" ADD CONSTRAINT "aarat_farmer_payments_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_purchase_deductions" ADD CONSTRAINT "aarat_purchase_deductions_purchase_id_aarat_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."aarat_purchases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_purchases" ADD CONSTRAINT "aarat_purchases_farmer_id_aarat_farmers_id_fk" FOREIGN KEY ("farmer_id") REFERENCES "public"."aarat_farmers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_purchases" ADD CONSTRAINT "aarat_purchases_commodity_id_aarat_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."aarat_commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_purchases" ADD CONSTRAINT "aarat_purchases_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_sales" ADD CONSTRAINT "aarat_sales_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_sales" ADD CONSTRAINT "aarat_sales_commodity_id_aarat_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."aarat_commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aarat_sales" ADD CONSTRAINT "aarat_sales_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_uploaded_by_user_id_users_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_customer_khata_entries" ADD CONSTRAINT "store_customer_khata_entries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_customer_payments" ADD CONSTRAINT "store_customer_payments_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_customer_payments" ADD CONSTRAINT "store_customer_payments_sale_id_store_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."store_sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_customer_payments" ADD CONSTRAINT "store_customer_payments_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_purchase_items" ADD CONSTRAINT "store_purchase_items_purchase_id_store_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."store_purchases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_purchase_items" ADD CONSTRAINT "store_purchase_items_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_purchases" ADD CONSTRAINT "store_purchases_supplier_id_store_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."store_suppliers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_purchases" ADD CONSTRAINT "store_purchases_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_sale_items" ADD CONSTRAINT "store_sale_items_sale_id_store_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."store_sales"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_sale_items" ADD CONSTRAINT "store_sale_items_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sales_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_sales" ADD CONSTRAINT "store_sales_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_stock_movements" ADD CONSTRAINT "store_stock_movements_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_stock_movements" ADD CONSTRAINT "store_stock_movements_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_supplier_khata_entries" ADD CONSTRAINT "store_supplier_khata_entries_supplier_id_store_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."store_suppliers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_supplier_payments" ADD CONSTRAINT "store_supplier_payments_supplier_id_store_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."store_suppliers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_supplier_payments" ADD CONSTRAINT "store_supplier_payments_purchase_id_store_purchases_id_fk" FOREIGN KEY ("purchase_id") REFERENCES "public"."store_purchases"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_supplier_payments" ADD CONSTRAINT "store_supplier_payments_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aarat_cmd_category_idx" ON "aarat_commodities" USING btree ("category");--> statement-breakpoint
CREATE INDEX "aarat_mov_cmd_idx" ON "aarat_commodity_movements" USING btree ("commodity_id","created_at");--> statement-breakpoint
CREATE INDEX "aarat_mov_ref_idx" ON "aarat_commodity_movements" USING btree ("reference_no");--> statement-breakpoint
CREATE INDEX "aarat_cust_khata_cust_idx" ON "aarat_customer_khata_entries" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "aarat_cust_pay_customer_idx" ON "aarat_customer_payments" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "aarat_cust_pay_sale_idx" ON "aarat_customer_payments" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "aarat_frm_khata_frm_idx" ON "aarat_farmer_khata_entries" USING btree ("farmer_id","created_at");--> statement-breakpoint
CREATE INDEX "aarat_frm_pay_farmer_idx" ON "aarat_farmer_payments" USING btree ("farmer_id");--> statement-breakpoint
CREATE INDEX "aarat_frm_pay_purchase_idx" ON "aarat_farmer_payments" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "aarat_farmers_name_idx" ON "aarat_farmers" USING btree ("name");--> statement-breakpoint
CREATE INDEX "aarat_ded_purchase_idx" ON "aarat_purchase_deductions" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "aarat_pur_farmer_idx" ON "aarat_purchases" USING btree ("farmer_id");--> statement-breakpoint
CREATE INDEX "aarat_pur_commodity_idx" ON "aarat_purchases" USING btree ("commodity_id");--> statement-breakpoint
CREATE INDEX "aarat_pur_date_idx" ON "aarat_purchases" USING btree ("purchase_date");--> statement-breakpoint
CREATE INDEX "aarat_sale_customer_idx" ON "aarat_sales" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "aarat_sale_commodity_idx" ON "aarat_sales" USING btree ("commodity_id");--> statement-breakpoint
CREATE INDEX "aarat_sale_date_idx" ON "aarat_sales" USING btree ("sale_date");--> statement-breakpoint
CREATE INDEX "attachments_entity_idx" ON "attachments" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idempotency_keys_user_idx" ON "idempotency_keys" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idempotency_keys_expires_idx" ON "idempotency_keys" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "user_sessions_user_id_idx" ON "user_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_sessions_family_id_idx" ON "user_sessions" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "user_sessions_expires_at_idx" ON "user_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "customers_name_idx" ON "customers" USING btree ("name");--> statement-breakpoint
CREATE INDEX "customers_phone_idx" ON "customers" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "store_cust_khata_cust_idx" ON "store_customer_khata_entries" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "store_cust_pay_customer_idx" ON "store_customer_payments" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "store_cust_pay_sale_idx" ON "store_customer_payments" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "store_products_category_idx" ON "store_products" USING btree ("category");--> statement-breakpoint
CREATE INDEX "store_products_name_idx" ON "store_products" USING btree ("name");--> statement-breakpoint
CREATE INDEX "store_pur_items_purchase_idx" ON "store_purchase_items" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "store_pur_supplier_idx" ON "store_purchases" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "store_pur_date_idx" ON "store_purchases" USING btree ("purchase_date");--> statement-breakpoint
CREATE INDEX "store_pur_status_idx" ON "store_purchases" USING btree ("status");--> statement-breakpoint
CREATE INDEX "store_sale_items_sale_idx" ON "store_sale_items" USING btree ("sale_id");--> statement-breakpoint
CREATE INDEX "store_sale_customer_idx" ON "store_sales" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "store_sale_date_idx" ON "store_sales" USING btree ("sale_date");--> statement-breakpoint
CREATE INDEX "store_sale_status_idx" ON "store_sales" USING btree ("status");--> statement-breakpoint
CREATE INDEX "store_mov_product_idx" ON "store_stock_movements" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE INDEX "store_mov_ref_idx" ON "store_stock_movements" USING btree ("reference_no");--> statement-breakpoint
CREATE INDEX "store_sup_khata_sup_idx" ON "store_supplier_khata_entries" USING btree ("supplier_id","created_at");--> statement-breakpoint
CREATE INDEX "store_sup_pay_supplier_idx" ON "store_supplier_payments" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "store_sup_pay_purchase_idx" ON "store_supplier_payments" USING btree ("purchase_id");--> statement-breakpoint
CREATE INDEX "store_suppliers_name_idx" ON "store_suppliers" USING btree ("name");