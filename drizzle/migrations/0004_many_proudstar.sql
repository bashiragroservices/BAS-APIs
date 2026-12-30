CREATE TABLE "payroll_employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(24) NOT NULL,
	"initials" varchar(8) NOT NULL,
	"name" varchar(140) NOT NULL,
	"designation" varchar(100) DEFAULT 'Staff' NOT NULL,
	"phone" varchar(30) DEFAULT '' NOT NULL,
	"cnic" varchar(24),
	"address" varchar(240) DEFAULT '' NOT NULL,
	"joining_date" date NOT NULL,
	"agreed_salary" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"opening_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"current_balance" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"last_tx_date" timestamp with time zone,
	"status" varchar(16) DEFAULT 'Active' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_employees_code_unique" UNIQUE("code"),
	CONSTRAINT "payroll_emp_agreed_non_neg" CHECK ("payroll_employees"."agreed_salary" >= 0),
	CONSTRAINT "payroll_emp_status_check" CHECK ("payroll_employees"."status" IN ('Active', 'Inactive'))
);
--> statement-breakpoint
CREATE TABLE "payroll_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"entry_no" varchar(32) NOT NULL,
	"employee_id" uuid NOT NULL,
	"entry_date" date NOT NULL,
	"salary_month" varchar(7) NOT NULL,
	"entry_type" varchar(24) NOT NULL,
	"description" varchar(280) NOT NULL,
	"payment_method" varchar(40),
	"reference" varchar(120) DEFAULT '' NOT NULL,
	"in_kind_source" varchar(16),
	"commodity_id" uuid,
	"commodity_code" varchar(32),
	"product_id" uuid,
	"product_code" varchar(32),
	"item_name" varchar(160),
	"item_qty" numeric(14, 4),
	"item_unit" varchar(24),
	"qty_in_mann" numeric(14, 4),
	"credit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"debit" numeric(14, 2) DEFAULT '0.00' NOT NULL,
	"running_balance" numeric(14, 2) NOT NULL,
	"notes" text,
	"recorded_by_user_id" uuid NOT NULL,
	"recorded_by_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payroll_entries_entry_no_unique" UNIQUE("entry_no"),
	CONSTRAINT "payroll_entry_type_check" CHECK ("payroll_entries"."entry_type" IN ('Opening', 'Salary', 'Cash Payout', 'In-Kind Goods', 'Bonus', 'Deduction')),
	CONSTRAINT "payroll_entry_source_check" CHECK ("payroll_entries"."in_kind_source" IS NULL OR "payroll_entries"."in_kind_source" IN ('aarat', 'store', 'manual')),
	CONSTRAINT "payroll_entry_credit_non_neg" CHECK ("payroll_entries"."credit" >= 0),
	CONSTRAINT "payroll_entry_debit_non_neg" CHECK ("payroll_entries"."debit" >= 0)
);
--> statement-breakpoint
ALTER TABLE "aarat_commodity_movements" DROP CONSTRAINT "aarat_mov_type_check";--> statement-breakpoint
ALTER TABLE "store_stock_movements" DROP CONSTRAINT "store_mov_type_check";--> statement-breakpoint
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_employee_id_payroll_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."payroll_employees"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_commodity_id_aarat_commodities_id_fk" FOREIGN KEY ("commodity_id") REFERENCES "public"."aarat_commodities"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_product_id_store_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."store_products"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_entries" ADD CONSTRAINT "payroll_entries_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payroll_emp_name_idx" ON "payroll_employees" USING btree ("name");--> statement-breakpoint
CREATE INDEX "payroll_entries_emp_idx" ON "payroll_entries" USING btree ("employee_id","entry_date","created_at");--> statement-breakpoint
CREATE INDEX "payroll_entries_month_idx" ON "payroll_entries" USING btree ("salary_month");--> statement-breakpoint
ALTER TABLE "aarat_commodity_movements" ADD CONSTRAINT "aarat_mov_type_check" CHECK ("aarat_commodity_movements"."type" IN ('Aarat Purchase', 'Aarat Sale', 'Adjustment', 'Reversal', 'Opening', 'Payroll'));--> statement-breakpoint
ALTER TABLE "store_stock_movements" ADD CONSTRAINT "store_mov_type_check" CHECK ("store_stock_movements"."type" IN ('Purchase', 'Sale', 'Adjustment', 'Reversal', 'Opening', 'Payroll'));