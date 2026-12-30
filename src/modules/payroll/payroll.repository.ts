import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { getDb, withTransaction, type DbExecutor } from '../../core/database/db.js';
import { branches, payrollEmployees, payrollEntries } from '../../core/database/schema/index.js';
import { parseDecimal, toDbMoney } from '../../shared/money/money.js';
import { toIsoDate } from '../../shared/types/common.js';
import type {
  CreateEmployeeRecordInput,
  CreatePayrollEntryInput,
  InKindSource,
  PayrollEntryType,
  StoredEmployee,
  StoredPayrollEntry,
  UpdateEmployeeMetadataInput,
} from './payroll.types.js';

function normalizeEntryType(raw: string): PayrollEntryType {
  if (
    raw === 'Opening' ||
    raw === 'Salary' ||
    raw === 'Cash Payout' ||
    raw === 'In-Kind Goods' ||
    raw === 'Bonus' ||
    raw === 'Deduction'
  ) {
    return raw;
  }
  return 'Cash Payout';
}

function normalizeSource(raw: string | null): InKindSource | null {
  if (raw === 'aarat' || raw === 'store' || raw === 'manual') {
    return raw;
  }
  return null;
}

function toStoredEmployee(row: typeof payrollEmployees.$inferSelect): StoredEmployee {
  return {
    id: row.id,
    code: row.code,
    initials: row.initials,
    name: row.name,
    designation: row.designation,
    branchId: row.branchId,
    branchCode: row.branchCode,
    phone: row.phone,
    cnic: row.cnic,
    address: row.address,
    joiningDate: row.joiningDate,
    agreedSalary: row.agreedSalary,
    openingBalance: row.openingBalance,
    currentBalance: row.currentBalance,
    lastTxDate: row.lastTxDate,
    status: row.status === 'Inactive' ? 'Inactive' : 'Active',
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toStoredEntry(row: typeof payrollEntries.$inferSelect): StoredPayrollEntry {
  return {
    id: row.id,
    entryNo: row.entryNo,
    employeeId: row.employeeId,
    entryDate: row.entryDate,
    salaryMonth: row.salaryMonth,
    entryType: normalizeEntryType(row.entryType),
    description: row.description,
    paymentMethod: row.paymentMethod,
    reference: row.reference,
    inKindSource: normalizeSource(row.inKindSource),
    commodityId: row.commodityId,
    commodityCode: row.commodityCode,
    productId: row.productId,
    productCode: row.productCode,
    itemName: row.itemName,
    itemQty: row.itemQty,
    itemUnit: row.itemUnit,
    qtyInMann: row.qtyInMann,
    credit: row.credit,
    debit: row.debit,
    runningBalance: row.runningBalance,
    notes: row.notes,
    recordedByUserId: row.recordedByUserId,
    recordedByName: row.recordedByName,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface MonthlyAggregatesRow {
  employeeId: string;
  cashDrawn: string;
  goodsDrawn: string;
  salaryPosted: string;
  bonusPosted: string;
  deductionPosted: string;
  salaryCount: number;
}

export class DrizzlePayrollRepository {
  private readonly executor: DbExecutor | null;

  constructor(executor: DbExecutor | null = null) {
    this.executor = executor;
  }

  getDbExecutor(): DbExecutor {
    return this.executor ?? getDb();
  }

  private get db(): DbExecutor {
    return this.executor ?? getDb();
  }

  async withTransaction<T>(fn: (txRepo: DrizzlePayrollRepository) => Promise<T>): Promise<T> {
    if (this.executor !== null) {
      return fn(this);
    }
    return withTransaction(async (tx) => fn(new DrizzlePayrollRepository(tx)));
  }

  async listEmployees(search?: string, branchCode?: string): Promise<StoredEmployee[]> {
    const q = search?.trim();
    const bCode = branchCode?.trim().toUpperCase();
    const conditions = [];
    if (q) {
      conditions.push(
        or(
          ilike(payrollEmployees.code, `%${q}%`),
          ilike(payrollEmployees.name, `%${q}%`),
          ilike(payrollEmployees.designation, `%${q}%`),
          ilike(payrollEmployees.phone, `%${q}%`),
        ),
      );
    }
    if (bCode) {
      if (bCode === 'HEAD_OFFICE') {
        conditions.push(sql`${payrollEmployees.branchId} IS NULL`);
      } else {
        conditions.push(sql`upper(${payrollEmployees.branchCode}) = ${bCode}`);
      }
    }
    const base = this.db.select().from(payrollEmployees);
    const filtered = conditions.length > 0 ? base.where(and(...conditions)) : base;
    const rows = await filtered.orderBy(desc(payrollEmployees.createdAt));
    return rows.map(toStoredEmployee);
  }

  async listBranchNamesMap(): Promise<Map<string, string>> {
    const rows = await this.db.select({ id: branches.id, name: branches.name }).from(branches);
    const map = new Map<string, string>();
    for (const r of rows) map.set(r.id, r.name);
    return map;
  }

  async findEmployeeByCodeOrName(codeOrName: string): Promise<StoredEmployee | null> {
    const norm = codeOrName.trim().toLowerCase();
    const rows = await this.db
      .select()
      .from(payrollEmployees)
      .where(
        or(
          sql`lower(${payrollEmployees.code}) = ${norm}`,
          sql`lower(${payrollEmployees.name}) = ${norm}`,
        ),
      )
      .limit(1);
    return rows[0] ? toStoredEmployee(rows[0]) : null;
  }

  async findEmployeeByCodeForUpdate(code: string): Promise<StoredEmployee | null> {
    const norm = code.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(payrollEmployees)
      .where(sql`upper(${payrollEmployees.code}) = ${norm}`)
      .for('update')
      .limit(1);
    return rows[0] ? toStoredEmployee(rows[0]) : null;
  }

  async findEmployeeByIdForUpdate(id: string): Promise<StoredEmployee | null> {
    const rows = await this.db
      .select()
      .from(payrollEmployees)
      .where(eq(payrollEmployees.id, id))
      .for('update')
      .limit(1);
    return rows[0] ? toStoredEmployee(rows[0]) : null;
  }

  async createEmployee(input: CreateEmployeeRecordInput): Promise<StoredEmployee> {
    const rows = await this.db.insert(payrollEmployees).values(input).returning();
    const created = rows[0];
    if (!created) throw new Error('Failed to create employee record.');
    return toStoredEmployee(created);
  }

  async updateEmployeeMetadata(
    id: string,
    input: UpdateEmployeeMetadataInput,
  ): Promise<StoredEmployee> {
    const rows = await this.db
      .update(payrollEmployees)
      .set({
        initials: input.initials,
        name: input.name,
        designation: input.designation,
        branchId: input.branchId,
        branchCode: input.branchCode,
        phone: input.phone,
        cnic: input.cnic,
        address: input.address,
        joiningDate: input.joiningDate,
        agreedSalary: input.agreedSalary,
        status: input.status,
        notes: input.notes,
        updatedAt: new Date(),
      })
      .where(eq(payrollEmployees.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update employee metadata.');
    return toStoredEmployee(updated);
  }

  async updateEmployeeBalance(
    id: string,
    currentBalance: string,
    lastTxDate: Date | null,
  ): Promise<StoredEmployee> {
    const rows = await this.db
      .update(payrollEmployees)
      .set({
        currentBalance,
        lastTxDate,
        updatedAt: new Date(),
      })
      .where(eq(payrollEmployees.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update employee balance.');
    return toStoredEmployee(updated);
  }

  async setOpeningBalanceValue(id: string, openingBalance: string): Promise<StoredEmployee> {
    const rows = await this.db
      .update(payrollEmployees)
      .set({ openingBalance, updatedAt: new Date() })
      .where(eq(payrollEmployees.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update employee opening balance.');
    return toStoredEmployee(updated);
  }

  async getMonthlyAggregates(salaryMonth: string): Promise<Map<string, MonthlyAggregatesRow>> {
    const rows = await this.db
      .select({
        employeeId: payrollEntries.employeeId,
        cashDrawn: sql<string>`COALESCE(SUM(CASE WHEN ${payrollEntries.entryType} = 'Cash Payout' THEN ${payrollEntries.debit} ELSE 0 END), '0.00')`,
        goodsDrawn: sql<string>`COALESCE(SUM(CASE WHEN ${payrollEntries.entryType} = 'In-Kind Goods' THEN ${payrollEntries.debit} ELSE 0 END), '0.00')`,
        salaryPosted: sql<string>`COALESCE(SUM(CASE WHEN ${payrollEntries.entryType} = 'Salary' THEN ${payrollEntries.credit} ELSE 0 END), '0.00')`,
        bonusPosted: sql<string>`COALESCE(SUM(CASE WHEN ${payrollEntries.entryType} = 'Bonus' THEN ${payrollEntries.credit} ELSE 0 END), '0.00')`,
        deductionPosted: sql<string>`COALESCE(SUM(CASE WHEN ${payrollEntries.entryType} = 'Deduction' THEN ${payrollEntries.debit} ELSE 0 END), '0.00')`,
        salaryCount: sql<number>`(COUNT(*) FILTER (WHERE ${payrollEntries.entryType} = 'Salary'))::int`,
      })
      .from(payrollEntries)
      .where(eq(payrollEntries.salaryMonth, salaryMonth))
      .groupBy(payrollEntries.employeeId);

    const map = new Map<string, MonthlyAggregatesRow>();
    for (const row of rows) {
      map.set(row.employeeId, row);
    }
    return map;
  }

  async hasRegularSalaryForMonth(employeeId: string, salaryMonth: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: payrollEntries.id })
      .from(payrollEntries)
      .where(
        and(
          eq(payrollEntries.employeeId, employeeId),
          eq(payrollEntries.salaryMonth, salaryMonth),
          eq(payrollEntries.entryType, 'Salary'),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async createEntry(input: CreatePayrollEntryInput): Promise<StoredPayrollEntry> {
    const rows = await this.db.insert(payrollEntries).values(input).returning();
    const created = rows[0];
    if (!created) throw new Error('Failed to create payroll entry.');
    return toStoredEntry(created);
  }

  async findEntryByNoForUpdate(entryNo: string): Promise<StoredPayrollEntry | null> {
    const norm = entryNo.trim().toUpperCase();
    const rows = await this.db
      .select()
      .from(payrollEntries)
      .where(sql`upper(${payrollEntries.entryNo}) = ${norm}`)
      .for('update')
      .limit(1);
    return rows[0] ? toStoredEntry(rows[0]) : null;
  }

  async findOpeningEntryForUpdate(employeeId: string): Promise<StoredPayrollEntry | null> {
    const rows = await this.db
      .select()
      .from(payrollEntries)
      .where(
        and(
          eq(payrollEntries.employeeId, employeeId),
          eq(payrollEntries.entryType, 'Opening'),
        ),
      )
      .for('update')
      .limit(1);
    return rows[0] ? toStoredEntry(rows[0]) : null;
  }

  async listEntriesByEmployee(
    employeeId: string,
    filters?: { month?: string; type?: string },
  ): Promise<StoredPayrollEntry[]> {
    const conditions = [eq(payrollEntries.employeeId, employeeId)];
    if (filters?.month) {
      conditions.push(eq(payrollEntries.salaryMonth, filters.month));
    }
    if (filters?.type && filters.type !== 'all') {
      conditions.push(eq(payrollEntries.entryType, filters.type));
    }
    const rows = await this.db
      .select()
      .from(payrollEntries)
      .where(and(...conditions))
      .orderBy(asc(payrollEntries.entryDate), asc(payrollEntries.createdAt), asc(payrollEntries.id))
      .limit(1000);
    return rows.map(toStoredEntry);
  }

  async updateEntryById(
    id: string,
    patch: Partial<{
      entryDate: string;
      salaryMonth: string;
      description: string;
      paymentMethod: string | null;
      reference: string;
      credit: string;
      debit: string;
      notes: string | null;
    }>,
  ): Promise<StoredPayrollEntry> {
    const rows = await this.db
      .update(payrollEntries)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(payrollEntries.id, id))
      .returning();
    const updated = rows[0];
    if (!updated) throw new Error('Failed to update payroll entry.');
    return toStoredEntry(updated);
  }

  async deleteEntryById(id: string): Promise<void> {
    await this.db.delete(payrollEntries).where(eq(payrollEntries.id, id));
  }

  async resequenceEmployeeLedger(employeeId: string): Promise<StoredEmployee> {
    const entries = await this.db
      .select()
      .from(payrollEntries)
      .where(eq(payrollEntries.employeeId, employeeId))
      .orderBy(
        asc(payrollEntries.entryDate),
        asc(payrollEntries.createdAt),
        asc(payrollEntries.id),
      );

    let running = parseDecimal(0);
    let latestDate: string | null = null;
    for (const row of entries) {
      running = running.plus(parseDecimal(row.credit)).minus(parseDecimal(row.debit));
      const nextBalStr = toDbMoney(running);
      latestDate = row.entryDate;
      if (row.runningBalance !== nextBalStr) {
        await this.db
          .update(payrollEntries)
          .set({ runningBalance: nextBalStr })
          .where(eq(payrollEntries.id, row.id));
      }
    }

    const lastTx = latestDate ? new Date(`${latestDate}T12:00:00Z`) : null;
    return this.updateEmployeeBalance(employeeId, toDbMoney(running), lastTx);
  }

  async hasNonOpeningEntries(employeeId: string): Promise<boolean> {
    const rows = await this.db
      .select({ id: payrollEntries.id })
      .from(payrollEntries)
      .where(
        and(
          eq(payrollEntries.employeeId, employeeId),
          sql`${payrollEntries.entryType} <> 'Opening'`,
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  async deleteEmployeeAndOpening(employeeId: string): Promise<void> {
    await this.db.delete(payrollEntries).where(eq(payrollEntries.employeeId, employeeId));
    await this.db.delete(payrollEmployees).where(eq(payrollEmployees.id, employeeId));
  }

  defaultCurrentMonth(): string {
    return toIsoDate(new Date()).slice(0, 7);
  }
}

export const defaultPayrollRepository = new DrizzlePayrollRepository();
