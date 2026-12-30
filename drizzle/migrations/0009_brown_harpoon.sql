CREATE TABLE "branch_khata_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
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
	CONSTRAINT "branch_khata_debit_non_neg" CHECK ("branch_khata_entries"."debit" >= 0),
	CONSTRAINT "branch_khata_credit_non_neg" CHECK ("branch_khata_entries"."credit" >= 0),
	CONSTRAINT "branch_khata_type_check" CHECK ("branch_khata_entries"."entry_type" IN ('Opening', 'Stock Dispatch', 'Stock Return', 'Payment', 'Adjustment', 'Reversal'))
);
--> statement-breakpoint
CREATE TABLE "branch_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_no" varchar(32) NOT NULL,
	"branch_id" uuid NOT NULL,
	"payment_date" date NOT NULL,
	"amount" numeric(14, 2) NOT NULL,
	"method" varchar(40) NOT NULL,
	"reference" varchar(120) DEFAULT '' NOT NULL,
	"notes" text,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_payments_payment_no_unique" UNIQUE("payment_no"),
	CONSTRAINT "branch_pay_pos" CHECK ("branch_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "branch_stock_balances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"branch_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"product_code" varchar(32) NOT NULL,
	"product_name" varchar(140) NOT NULL,
	"category" varchar(40) NOT NULL,
	"packing" varchar(60) NOT NULL,
	"unit" varchar(24) NOT NULL,
	"available_qty" numeric(14, 3) DEFAULT '0.000' NOT NULL,
	"avg_unit_rate" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"last_transfer_date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_stock_qty_non_neg" CHECK ("branch_stock_balances"."available_qty" >= 0),
	CONSTRAINT "branch_stock_rate_non_neg" CHECK ("branch_stock_balances"."avg_unit_rate" >= 0)
);
--> statement-breakpoint
CREATE TABLE "branch_stock_transfer_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transfer_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"product_code" varchar(32) NOT NULL,
	"product_name" varchar(140) NOT NULL,
	"category" varchar(40) NOT NULL,
	"packing" varchar(60) NOT NULL,
	"unit" varchar(24) NOT NULL,
	"qty" numeric(14, 3) NOT NULL,
	"rate" numeric(14, 2) NOT NULL,
	"line_total" numeric(14, 2) NOT NULL,
	CONSTRAINT "branch_tr_item_qty_pos" CHECK ("branch_stock_transfer_items"."qty" > 0),
	CONSTRAINT "branch_tr_item_rate_non_neg" CHECK ("branch_stock_transfer_items"."rate" >= 0)
);
--> statement-breakpoint
CREATE TABLE "branch_stock_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transfer_no" varchar(32) NOT NULL,
	"branch_id" uuid NOT NULL,
	"branch_code" varchar(24) NOT NULL,
	"branch_name" varchar(140) NOT NULL,
	"direction" varchar(16) NOT NULL,
	"transfer_date" date NOT NULL,
	"status" varchar(16) DEFAULT 'Fulfilled' NOT NULL,
	"items_count" integer DEFAULT 0 NOT NULL,
	"total_amount" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"reason" varchar(240),
	"notes" text,
	"fulfilled_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branch_stock_transfers_transfer_no_unique" UNIQUE("transfer_no"),
	CONSTRAINT "branch_tr_dir_check" CHECK ("branch_stock_transfers"."direction" IN ('dispatch', 'request')),
	CONSTRAINT "branch_tr_status_check" CHECK ("branch_stock_transfers"."status" IN ('Pending', 'Fulfilled', 'Cancelled')),
	CONSTRAINT "branch_tr_total_non_neg" CHECK ("branch_stock_transfers"."total_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "branches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(24) NOT NULL,
	"initials" varchar(8) NOT NULL,
	"name" varchar(140) NOT NULL,
	"manager_name" varchar(140) DEFAULT '' NOT NULL,
	"phone" varchar(30) DEFAULT '' NOT NULL,
	"address" varchar(240) DEFAULT '' NOT NULL,
	"opening_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"current_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"last_tx_date" timestamp with time zone,
	"status" varchar(16) DEFAULT 'Active' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "branches_code_unique" UNIQUE("code"),
	CONSTRAINT "branches_status_check" CHECK ("branches"."status" IN ('Active', 'Inactive'))
);
--> statement-breakpoint
ALTER TABLE "store_stock_movements" DROP CONSTRAINT "store_mov_type_check";--> statement-breakpoint
ALTER TABLE "payroll_employees" ADD COLUMN "branch_id" uuid;--> statement-breakpoint
ALTER TABLE "payroll_employees" ADD COLUMN "branch_code" varchar(24);--> statement-breakpoint
ALTER TABLE "branch_khata_entries" ADD CONSTRAINT "branch_khata_entries_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_payments" ADD CONSTRAINT "branch_payments_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_payments" ADD CONSTRAINT "branch_payments_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_stock_balances" ADD CONSTRAINT "branch_stock_balances_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_stock_balances" ADD CONSTRAINT "branch_stock_balances_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_stock_transfer_items" ADD CONSTRAINT "branch_stock_transfer_items_transfer_id_branch_stock_transfers_id_fk" FOREIGN KEY ("transfer_id") REFERENCES "public"."branch_stock_transfers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_stock_transfer_items" ADD CONSTRAINT "branch_stock_transfer_items_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_stock_transfers" ADD CONSTRAINT "branch_stock_transfers_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "branch_stock_transfers" ADD CONSTRAINT "branch_stock_transfers_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "branch_khata_branch_idx" ON "branch_khata_entries" USING btree ("branch_id","entry_date","created_at");--> statement-breakpoint
CREATE INDEX "branch_pay_branch_idx" ON "branch_payments" USING btree ("branch_id","payment_date");--> statement-breakpoint
CREATE UNIQUE INDEX "branch_stock_branch_prod_uidx" ON "branch_stock_balances" USING btree ("branch_id","product_id");--> statement-breakpoint
CREATE INDEX "branch_stock_prod_idx" ON "branch_stock_balances" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "branch_tr_items_tr_idx" ON "branch_stock_transfer_items" USING btree ("transfer_id");--> statement-breakpoint
CREATE INDEX "branch_tr_branch_idx" ON "branch_stock_transfers" USING btree ("branch_id","transfer_date");--> statement-breakpoint
CREATE INDEX "branch_tr_status_idx" ON "branch_stock_transfers" USING btree ("status");--> statement-breakpoint
CREATE INDEX "branches_name_idx" ON "branches" USING btree ("name");--> statement-breakpoint
ALTER TABLE "payroll_employees" ADD CONSTRAINT "payroll_employees_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payroll_emp_branch_idx" ON "payroll_employees" USING btree ("branch_id");--> statement-breakpoint
ALTER TABLE "store_stock_movements" ADD CONSTRAINT "store_mov_type_check" CHECK ("store_stock_movements"."type" IN ('Purchase', 'Sale', 'Adjustment', 'Reversal', 'Opening', 'Payroll', 'Aarat Advance', 'Branch Dispatch', 'Branch Return'));