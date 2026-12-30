import { ConflictError, NotFoundError, ValidationError } from '../../core/errors/AppError.js';
import {
  addMoney,
  compareDecimal,
  convertKgToMann,
  parseDecimal,
  subMoney,
  toDbMann,
  toDbMoney,
  toDbQty,
  toMannNumber,
  toMoneyNumber,
  toQtyNumber,
} from '../../shared/money/money.js';
import { nextDocumentSequence } from '../../shared/numbering/sequence.js';
import {
  paginateArray,
  type PageSizeLimit,
  type PaginatedResult,
} from '../../shared/pagination/pagination.js';
import {
  deriveInitials,
  formatDisplayDate,
  toIsoDate,
} from '../../shared/types/common.js';
import { DrizzleCommoditiesRepository } from '../aarat/commodities/commodities.repository.js';
import { DrizzleBranchesRepository } from '../branches/branches.repository.js';
import { DrizzleProductsRepository } from '../store/products/products.repository.js';
import {
  defaultPayrollRepository,
  DrizzlePayrollRepository,
  type MonthlyAggregatesRow,
} from './payroll.repository.js';
import type {
  CreateEmployeeInput,
  PostMonthlySalariesInput,
  RecordAdjustmentInput,
  RecordInKindInput,
  RecordPayoutInput,
  UpdateEmployeeInput,
  UpdatePayrollEntryInput,
} from './payroll.schema.js';
import type {
  EmployeeDto,
  PayrollEntryDto,
  PayrollLedgerSummary,
  PayrollListSummary,
  StoredEmployee,
  StoredPayrollEntry,
} from './payroll.types.js';

function toEmployeeDto(
  row: StoredEmployee,
  selectedMonth: string,
  agg?: MonthlyAggregatesRow,
  branchName?: string | null,
): EmployeeDto {
  const effectiveDate = row.lastTxDate ?? row.createdAt;
  const isoDate = toIsoDate(effectiveDate);
  const agreedNum = toMoneyNumber(row.agreedSalary);
  const monthCashDrawn = toMoneyNumber(agg?.cashDrawn ?? '0.00');
  const monthGoodsDrawn = toMoneyNumber(agg?.goodsDrawn ?? '0.00');
  const monthTotalDrawn = toMoneyNumber(addMoney(agg?.cashDrawn ?? '0.00', agg?.goodsDrawn ?? '0.00'));
  const monthSalaryPosted = toMoneyNumber(agg?.salaryPosted ?? '0.00');
  const monthBonus = toMoneyNumber(agg?.bonusPosted ?? '0.00');
  const monthDeduction = toMoneyNumber(agg?.deductionPosted ?? '0.00');
  const monthExceededBy = Math.max(0, Number((monthTotalDrawn - agreedNum).toFixed(2)));

  return {
    code: row.code,
    initials: row.initials,
    name: row.name,
    designation: row.designation,
    branchCode: row.branchCode,
    branchName: branchName ?? null,
    phone: row.phone,
    cnic: row.cnic,
    address: row.address,
    joiningDate: formatDisplayDate(row.joiningDate),
    isoJoiningDate: row.joiningDate,
    agreedSalary: agreedNum,
    openingBalance: toMoneyNumber(row.openingBalance),
    currentBalance: toMoneyNumber(row.currentBalance),
    lastTx: formatDisplayDate(isoDate),
    isoDate,
    status: row.status,
    notes: row.notes,
    selectedMonth,
    monthCashDrawn,
    monthGoodsDrawn,
    monthTotalDrawn,
    monthSalaryPosted,
    monthBonus,
    monthDeduction,
    monthExceededBy,
    hasPostedMonthSalary: (agg?.salaryCount ?? 0) > 0,
  };
}

function toEntryDto(row: StoredPayrollEntry, employee: StoredEmployee): PayrollEntryDto {
  return {
    id: row.entryNo,
    entryNo: row.entryNo,
    employeeCode: employee.code,
    employeeName: employee.name,
    date: formatDisplayDate(row.entryDate),
    isoDate: row.entryDate,
    salaryMonth: row.salaryMonth,
    type: row.entryType,
    description: row.description,
    ...(row.paymentMethod ? { paymentMethod: row.paymentMethod } : {}),
    reference: row.reference || row.entryNo,
    ...(row.inKindSource ? { inKindSource: row.inKindSource } : {}),
    ...(row.commodityCode ? { commodityCode: row.commodityCode } : {}),
    ...(row.productCode ? { productCode: row.productCode } : {}),
    ...(row.itemName ? { itemName: row.itemName } : {}),
    ...(row.itemQty !== null ? { itemQty: toQtyNumber(row.itemQty) } : {}),
    ...(row.itemUnit ? { itemUnit: row.itemUnit } : {}),
    ...(row.qtyInMann !== null ? { qtyInMann: toMannNumber(row.qtyInMann) } : {}),
    credit: toMoneyNumber(row.credit),
    debit: toMoneyNumber(row.debit),
    runningBalance: toMoneyNumber(row.runningBalance),
    ...(row.notes ? { notes: row.notes } : {}),
    recordedBy: row.recordedByName,
  };
}

export class PayrollService {
  private readonly repo: DrizzlePayrollRepository;

  constructor(repo: DrizzlePayrollRepository = defaultPayrollRepository) {
    this.repo = repo;
  }

  async listEmployees(options?: {
    search?: string;
    month?: string;
    branchCode?: string;
  }): Promise<EmployeeDto[]> {
    const month = options?.month ?? this.repo.defaultCurrentMonth();
    const [employees, monthlyAgg, branchNames] = await Promise.all([
      this.repo.listEmployees(options?.search, options?.branchCode),
      this.repo.getMonthlyAggregates(month),
      this.repo.listBranchNamesMap(),
    ]);
    return employees.map((e) =>
      toEmployeeDto(
        e,
        month,
        monthlyAgg.get(e.id),
        e.branchId ? branchNames.get(e.branchId) ?? null : null,
      ),
    );
  }

  async listEmployeesPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    month?: string | undefined;
    branchCode?: string | undefined;
    status?: 'all' | 'Active' | 'Inactive' | undefined;
    balance?: 'all' | 'payable' | 'overdrawn' | 'exceeded' | undefined;
  }): Promise<PaginatedResult<EmployeeDto, PayrollListSummary>> {
    const all = await this.listEmployees({
      ...(options.month ? { month: options.month } : {}),
      ...(options.branchCode ? { branchCode: options.branchCode } : {}),
    });
    const active = all.filter((e) => e.status === 'Active');
    const summary: PayrollListSummary = {
      totalEmployees: all.length,
      activeCount: active.length,
      agreedPayroll: active.reduce((s, e) => s + e.agreedSalary, 0),
      monthDrawn: all.reduce((s, e) => s + e.monthTotalDrawn, 0),
      monthCash: all.reduce((s, e) => s + e.monthCashDrawn, 0),
      monthGoods: all.reduce((s, e) => s + e.monthGoodsDrawn, 0),
      totalPayable: all.reduce((s, e) => s + Math.max(0, e.currentBalance), 0),
      totalOverdrawn: all.reduce((s, e) => s + Math.max(0, -e.currentBalance), 0),
      payableCount: all.filter((e) => e.currentBalance > 0).length,
      exceededCount: all.filter((e) => e.monthExceededBy > 0).length,
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const st = options.status ?? 'all';
    const bal = options.balance ?? 'all';

    const filtered = all.filter((e) => {
      const okQ =
        !q ||
        e.name.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q) ||
        (e.address || '').toLowerCase().includes(q) ||
        e.phone.includes(q) ||
        e.code.toLowerCase().includes(q);
      const okSt = st === 'all' || e.status === st;
      const okBal =
        bal === 'all' ||
        (bal === 'payable'
          ? e.currentBalance > 0
          : bal === 'overdrawn'
            ? e.currentBalance < 0
            : e.monthExceededBy > 0);
      return okQ && okSt && okBal;
    });

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async getEmployee(codeOrName: string, month?: string): Promise<EmployeeDto> {
    const selectedMonth = month ?? this.repo.defaultCurrentMonth();
    const found = await this.repo.findEmployeeByCodeOrName(codeOrName);
    if (!found) {
      throw new NotFoundError('Employee not found.');
    }
    const [monthlyAgg, branchNames] = await Promise.all([
      this.repo.getMonthlyAggregates(selectedMonth),
      this.repo.listBranchNamesMap(),
    ]);
    return toEmployeeDto(
      found,
      selectedMonth,
      monthlyAgg.get(found.id),
      found.branchId ? branchNames.get(found.branchId) ?? null : null,
    );
  }

  async listLedger(
    codeOrName: string,
    filters?: { month?: string; type?: string },
  ): Promise<PayrollEntryDto[]> {
    const found = await this.repo.findEmployeeByCodeOrName(codeOrName);
    if (!found) {
      throw new NotFoundError('Employee not found.');
    }
    const rows = await this.repo.listEntriesByEmployee(found.id, filters);
    return rows.map((row) => toEntryDto(row, found));
  }

  async listLedgerPaginated(
    codeOrName: string,
    options: {
      month?: string | undefined;
      type?: string | undefined;
      search?: string | undefined;
      page: number;
      limit: PageSizeLimit;
    },
  ): Promise<PaginatedResult<PayrollEntryDto, PayrollLedgerSummary>> {
    const entries = await this.listLedger(codeOrName, {
      ...(options.month !== undefined ? { month: options.month } : {}),
      ...(options.type !== undefined ? { type: options.type } : {}),
    });
    const q = (options.search ?? '').trim().toLowerCase();
    const filtered = !q
      ? entries
      : entries.filter(
          (e) =>
            e.reference.toLowerCase().includes(q) || e.description.toLowerCase().includes(q),
        );
    const summary: PayrollLedgerSummary = {
      sumCredit: filtered.reduce((s, e) => s + e.credit, 0),
      sumDebit: filtered.reduce((s, e) => s + e.debit, 0),
    };
    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async createEmployee(
    input: CreateEmployeeInput,
    actor: { userId: string; userName: string },
  ): Promise<EmployeeDto> {
    const selectedMonth = this.repo.defaultCurrentMonth();
    return this.repo.withTransaction(async (txRepo) => {
      const db = txRepo.getDbExecutor();
      const txBranchesRepo = new DrizzleBranchesRepository(db);
      let resolvedBranchId: string | null = null;
      let resolvedBranchCode: string | null = null;
      let resolvedBranchName: string | null = null;
      if (input.branchCode?.trim()) {
        const br = await txBranchesRepo.findByCodeOrName(input.branchCode.trim());
        if (!br) throw new NotFoundError(`Branch "${input.branchCode.trim()}" not found.`);
        resolvedBranchId = br.id;
        resolvedBranchCode = br.code;
        resolvedBranchName = br.name;
      }

      const code = await nextDocumentSequence(db, 'EMP', { padLength: 3 });
      const agreedStr = toDbMoney(input.agreedSalary, 'agreedSalary');
      const openAmtStr = toDbMoney(input.openingBalance, 'openingBalance');
      const hasOpening = compareDecimal(openAmtStr, 0) > 0;
      const isAdvance = input.openingBalanceType === 'advance';
      const signedOpeningStr = hasOpening
        ? isAdvance
          ? toDbMoney(subMoney('0.00', openAmtStr))
          : openAmtStr
        : '0.00';

      const todayIso = toIsoDate(new Date());
      const joiningDate = input.joiningDate ?? todayIso;
      const openingDate = input.openingDate ?? todayIso;
      const openingTs = hasOpening ? new Date(`${openingDate}T12:00:00Z`) : null;

      const created = await txRepo.createEmployee({
        code,
        initials: deriveInitials(input.name),
        name: input.name,
        designation: input.designation,
        branchId: resolvedBranchId,
        branchCode: resolvedBranchCode,
        phone: input.phone,
        cnic: input.cnic?.trim() || null,
        address: input.address,
        joiningDate,
        agreedSalary: agreedStr,
        openingBalance: signedOpeningStr,
        currentBalance: signedOpeningStr,
        lastTxDate: openingTs,
        status: input.status,
        notes: input.notes ?? null,
      });

      if (hasOpening) {
        const entryNo = await nextDocumentSequence(db, 'PAYR', { padLength: 4 });
        await txRepo.createEntry({
          entryNo,
          employeeId: created.id,
          entryDate: openingDate,
          salaryMonth: openingDate.slice(0, 7),
          entryType: 'Opening',
          description: isAdvance
            ? 'Brought-forward excess advance owed by employee'
            : 'Opening payable salary balance',
          paymentMethod: null,
          reference: code,
          inKindSource: null,
          commodityId: null,
          commodityCode: null,
          productId: null,
          productCode: null,
          itemName: null,
          itemQty: null,
          itemUnit: null,
          qtyInMann: null,
          credit: isAdvance ? '0.00' : openAmtStr,
          debit: isAdvance ? openAmtStr : '0.00',
          runningBalance: signedOpeningStr,
          notes: null,
          recordedByUserId: actor.userId,
          recordedByName: actor.userName,
        });
      }

      return toEmployeeDto(created, selectedMonth, undefined, resolvedBranchName);
    });
  }

  async updateEmployee(
    codeOrName: string,
    input: UpdateEmployeeInput,
    actor: { userId: string; userName: string },
  ): Promise<EmployeeDto> {
    const selectedMonth = this.repo.defaultCurrentMonth();
    return this.repo.withTransaction(async (txRepo) => {
      const db = txRepo.getDbExecutor();
      const txBranchesRepo = new DrizzleBranchesRepository(db);
      const existingLookup = await txRepo.findEmployeeByCodeOrName(codeOrName);
      if (!existingLookup) throw new NotFoundError('Employee not found.');

      const locked = await txRepo.findEmployeeByCodeForUpdate(existingLookup.code);
      if (!locked) throw new NotFoundError('Employee not found.');

      let resolvedBranchId: string | null = locked.branchId;
      let resolvedBranchCode: string | null = locked.branchCode;
      let resolvedBranchName: string | null = null;
      if (input.branchCode !== undefined) {
        if (input.branchCode && input.branchCode.trim()) {
          const br = await txBranchesRepo.findByCodeOrName(input.branchCode.trim());
          if (!br) throw new NotFoundError(`Branch "${input.branchCode.trim()}" not found.`);
          resolvedBranchId = br.id;
          resolvedBranchCode = br.code;
          resolvedBranchName = br.name;
        } else {
          resolvedBranchId = null;
          resolvedBranchCode = null;
          resolvedBranchName = null;
        }
      } else if (locked.branchId) {
        const br = await txBranchesRepo.findById(locked.branchId);
        resolvedBranchName = br?.name ?? null;
      }

      let updated = await txRepo.updateEmployeeMetadata(locked.id, {
        initials: deriveInitials(input.name),
        name: input.name,
        designation: input.designation,
        branchId: resolvedBranchId,
        branchCode: resolvedBranchCode,
        phone: input.phone,
        cnic: input.cnic?.trim() || null,
        address: input.address,
        joiningDate: input.joiningDate ?? locked.joiningDate,
        agreedSalary: toDbMoney(input.agreedSalary, 'agreedSalary'),
        status: input.status,
        notes: input.notes ?? null,
      });

      if (input.openingBalance !== undefined) {
        const openAmtStr = toDbMoney(input.openingBalance, 'openingBalance');
        const hasOpening = compareDecimal(openAmtStr, 0) > 0;
        const type =
          input.openingBalanceType ??
          (parseDecimal(locked.openingBalance).lt(0) ? 'advance' : 'payable');
        const nextSignedStr = hasOpening
          ? type === 'advance'
            ? toDbMoney(subMoney('0.00', openAmtStr))
            : openAmtStr
          : '0.00';

        if (nextSignedStr !== locked.openingBalance) {
          await txRepo.setOpeningBalanceValue(locked.id, nextSignedStr);
          const openingEntry = await txRepo.findOpeningEntryForUpdate(locked.id);
          if (openingEntry) {
            if (!hasOpening) {
              await txRepo.deleteEntryById(openingEntry.id);
            } else {
              await txRepo.updateEntryById(openingEntry.id, {
                credit: type === 'advance' ? '0.00' : openAmtStr,
                debit: type === 'advance' ? openAmtStr : '0.00',
                description:
                  type === 'advance'
                    ? 'Brought-forward excess advance owed by employee'
                    : 'Opening payable salary balance',
              });
            }
          } else if (hasOpening) {
            const db = txRepo.getDbExecutor();
            const entryNo = await nextDocumentSequence(db, 'PAYR', { padLength: 4 });
            const openDate = toIsoDate(locked.createdAt);
            await txRepo.createEntry({
              entryNo,
              employeeId: locked.id,
              entryDate: openDate,
              salaryMonth: openDate.slice(0, 7),
              entryType: 'Opening',
              description:
                type === 'advance'
                  ? 'Brought-forward excess advance owed by employee'
                  : 'Opening payable salary balance',
              paymentMethod: null,
              reference: locked.code,
              inKindSource: null,
              commodityId: null,
              commodityCode: null,
              productId: null,
              productCode: null,
              itemName: null,
              itemQty: null,
              itemUnit: null,
              qtyInMann: null,
              credit: type === 'advance' ? '0.00' : openAmtStr,
              debit: type === 'advance' ? openAmtStr : '0.00',
              runningBalance: nextSignedStr,
              notes: null,
              recordedByUserId: actor.userId,
              recordedByName: actor.userName,
            });
          }
          updated = await txRepo.resequenceEmployeeLedger(locked.id);
        }
      }

      const monthlyAgg = await txRepo.getMonthlyAggregates(selectedMonth);
      return toEmployeeDto(updated, selectedMonth, monthlyAgg.get(updated.id), resolvedBranchName);
    });
  }

  async toggleStatus(codeOrName: string): Promise<EmployeeDto> {
    const selectedMonth = this.repo.defaultCurrentMonth();
    return this.repo.withTransaction(async (txRepo) => {
      const lookup = await txRepo.findEmployeeByCodeOrName(codeOrName);
      if (!lookup) throw new NotFoundError('Employee not found.');
      const locked = await txRepo.findEmployeeByCodeForUpdate(lookup.code);
      if (!locked) throw new NotFoundError('Employee not found.');

      const nextStatus = locked.status === 'Active' ? 'Inactive' : 'Active';
      const updated = await txRepo.updateEmployeeMetadata(locked.id, {
        initials: locked.initials,
        name: locked.name,
        designation: locked.designation,
        branchId: locked.branchId,
        branchCode: locked.branchCode,
        phone: locked.phone,
        cnic: locked.cnic,
        address: locked.address,
        joiningDate: locked.joiningDate,
        agreedSalary: locked.agreedSalary,
        status: nextStatus,
        notes: locked.notes,
      });
      const [monthlyAgg, branchNames] = await Promise.all([
        txRepo.getMonthlyAggregates(selectedMonth),
        txRepo.listBranchNamesMap(),
      ]);
      return toEmployeeDto(
        updated,
        selectedMonth,
        monthlyAgg.get(updated.id),
        updated.branchId ? branchNames.get(updated.branchId) ?? null : null,
      );
    });
  }

  async deleteEmployee(codeOrName: string): Promise<{ deletedCode: string }> {
    return this.repo.withTransaction(async (txRepo) => {
      const lookup = await txRepo.findEmployeeByCodeOrName(codeOrName);
      if (!lookup) throw new NotFoundError('Employee not found.');
      const locked = await txRepo.findEmployeeByCodeForUpdate(lookup.code);
      if (!locked) throw new NotFoundError('Employee not found.');

      const hasHistory = await txRepo.hasNonOpeningEntries(locked.id);
      if (hasHistory) {
        throw new ConflictError(
          `Cannot delete ${locked.code} because salary or payout history exists. Delete those entries first or mark employee Inactive.`,
        );
      }

      await txRepo.deleteEmployeeAndOpening(locked.id);
      return { deletedCode: locked.code };
    });
  }

  async recordPayout(
    codeOrName: string,
    input: RecordPayoutInput,
    actor: { userId: string; userName: string },
  ): Promise<PayrollEntryDto> {
    const amountStr = toDbMoney(input.amount, 'amount');
    const salaryMonth = input.salaryMonth ?? input.date.slice(0, 7);

    return this.repo.withTransaction(async (txRepo) => {
      const lookup = await txRepo.findEmployeeByCodeOrName(codeOrName);
      if (!lookup) throw new NotFoundError('Employee not found.');
      const emp = await txRepo.findEmployeeByCodeForUpdate(lookup.code);
      if (!emp) throw new NotFoundError('Employee not found.');
      if (emp.status !== 'Active') {
        throw new ConflictError(`Employee ${emp.code} is Inactive.`);
      }

      const db = txRepo.getDbExecutor();
      const entryNo = await nextDocumentSequence(db, 'PAYR', { padLength: 4 });
      const ref = input.reference || entryNo;
      const nextBal = toDbMoney(subMoney(emp.currentBalance, amountStr));

      const created = await txRepo.createEntry({
        entryNo,
        employeeId: emp.id,
        entryDate: input.date,
        salaryMonth,
        entryType: 'Cash Payout',
        description: `Salary draw / advance via ${input.method}`,
        paymentMethod: input.method,
        reference: ref,
        inKindSource: null,
        commodityId: null,
        commodityCode: null,
        productId: null,
        productCode: null,
        itemName: null,
        itemQty: null,
        itemUnit: null,
        qtyInMann: null,
        credit: '0.00',
        debit: amountStr,
        runningBalance: nextBal,
        notes: input.notes ?? null,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      const refreshedEmp = await txRepo.resequenceEmployeeLedger(emp.id);
      const entries = await txRepo.listEntriesByEmployee(emp.id);
      const savedEntry = entries.find((e) => e.id === created.id) ?? created;
      return toEntryDto(savedEntry, refreshedEmp);
    });
  }

  async recordInKind(
    codeOrName: string,
    input: RecordInKindInput,
    actor: { userId: string; userName: string },
  ): Promise<PayrollEntryDto> {
    const valueStr = toDbMoney(input.valueAmount, 'valueAmount');
    const salaryMonth = input.salaryMonth ?? input.date.slice(0, 7);

    return this.repo.withTransaction(async (txRepo) => {
      const lookup = await txRepo.findEmployeeByCodeOrName(codeOrName);
      if (!lookup) throw new NotFoundError('Employee not found.');
      const emp = await txRepo.findEmployeeByCodeForUpdate(lookup.code);
      if (!emp) throw new NotFoundError('Employee not found.');
      if (emp.status !== 'Active') {
        throw new ConflictError(`Employee ${emp.code} is Inactive.`);
      }

      const db = txRepo.getDbExecutor();
      const entryNo = await nextDocumentSequence(db, 'PAYR', { padLength: 4 });
      const ref = input.reference || entryNo;

      let commodityId: string | null = null;
      let commodityCode: string | null = null;
      let productId: string | null = null;
      let productCode: string | null = null;
      let itemName = input.itemName.trim();
      let itemQtyStr = toDbQty(input.qty, 'qty');
      let itemUnit = input.unit;
      let qtyInMannStr: string | null = null;

      if (input.source === 'aarat') {
        const commoditiesRepo = new DrizzleCommoditiesRepository(db);
        const commodity = await commoditiesRepo.findByCodeForUpdate(input.commodityCode ?? '');
        if (!commodity) {
          throw new NotFoundError(`Commodity "${input.commodityCode ?? ''}" not found.`);
        }
        if (commodity.status !== 'Active') {
          throw new ConflictError(`Commodity ${commodity.code} is Inactive.`);
        }

        const qtyDec = parseDecimal(input.qty, 'qty');
        const qtyInMannDec =
          input.unit === 'Mann' ? qtyDec : convertKgToMann(qtyDec, commodity.kgPerMann);
        if (parseDecimal(commodity.availMann).lt(qtyInMannDec)) {
          throw new ConflictError(
            `Insufficient stock for ${commodity.name}. Available: ${commodity.availMann} Mann, requested: ${toDbMann(qtyInMannDec)} Mann.`,
          );
        }

        const nextAvailMann = toDbMann(parseDecimal(commodity.availMann).minus(qtyInMannDec));
        await commoditiesRepo.updateStockAndAvgRate(
          commodity.id,
          nextAvailMann,
          commodity.avgRatePerMann,
        );

        const movNo = await nextDocumentSequence(db, 'CMOV', { padLength: 4 });
        await commoditiesRepo.createMovement({
          movementNo: movNo,
          commodityId: commodity.id,
          commodityCode: commodity.code,
          movementDate: input.date,
          referenceNo: entryNo,
          type: 'Payroll',
          partyOrDescription: `Salary issue — ${emp.name} (${toDbMann(qtyDec)} ${input.unit})`,
          qtyChangeMann: toDbMann(qtyInMannDec.neg()),
          balanceAfterMann: nextAvailMann,
          createdByUserId: actor.userId,
        });

        commodityId = commodity.id;
        commodityCode = commodity.code;
        itemName = `${commodity.name} — ${commodity.variety}`;
        itemQtyStr = toDbMann(qtyDec);
        qtyInMannStr = toDbMann(qtyInMannDec);
      } else if (input.source === 'store') {
        const productsRepo = new DrizzleProductsRepository(db);
        const product = await productsRepo.findByCodeForUpdate(input.productCode ?? '');
        if (!product) {
          throw new NotFoundError(`Product "${input.productCode ?? ''}" not found.`);
        }
        if (product.status !== 'Active') {
          throw new ConflictError(`Product ${product.code} is Inactive.`);
        }

        const qtyDec = parseDecimal(input.qty, 'qty');
        if (parseDecimal(product.availableQty).lt(qtyDec)) {
          throw new ConflictError(
            `Insufficient stock for ${product.name}. Available: ${product.availableQty} ${product.unit}, requested: ${toDbQty(qtyDec)} ${product.unit}.`,
          );
        }

        const nextAvailQty = toDbQty(parseDecimal(product.availableQty).minus(qtyDec));
        await productsRepo.updateStockAndPurchasePrice(
          product.id,
          nextAvailQty,
          product.purchasePrice,
        );

        const movNo = await nextDocumentSequence(db, 'MOV', { padLength: 4 });
        await productsRepo.createMovement({
          movementNo: movNo,
          productId: product.id,
          productCode: product.code,
          movementDate: input.date,
          referenceNo: entryNo,
          type: 'Payroll',
          partyOrDescription: `Salary issue — ${emp.name} (${toDbQty(qtyDec)} ${product.unit})`,
          qtyIn: '0.000',
          qtyOut: toDbQty(qtyDec),
          balanceAfter: nextAvailQty,
          createdByUserId: actor.userId,
        });

        productId = product.id;
        productCode = product.code;
        itemName = product.name;
        itemQtyStr = toDbQty(qtyDec);
        itemUnit = product.unit;
      }

      const nextBal = toDbMoney(subMoney(emp.currentBalance, valueStr));
      const description = `In-kind issue: ${itemName} (${toQtyNumber(itemQtyStr)} ${itemUnit})`;

      const created = await txRepo.createEntry({
        entryNo,
        employeeId: emp.id,
        entryDate: input.date,
        salaryMonth,
        entryType: 'In-Kind Goods',
        description,
        paymentMethod: null,
        reference: ref,
        inKindSource: input.source,
        commodityId,
        commodityCode,
        productId,
        productCode,
        itemName,
        itemQty: itemQtyStr,
        itemUnit,
        qtyInMann: qtyInMannStr,
        credit: '0.00',
        debit: valueStr,
        runningBalance: nextBal,
        notes: input.notes ?? null,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      const refreshedEmp = await txRepo.resequenceEmployeeLedger(emp.id);
      const entries = await txRepo.listEntriesByEmployee(emp.id);
      const savedEntry = entries.find((e) => e.id === created.id) ?? created;
      return toEntryDto(savedEntry, refreshedEmp);
    });
  }

  async recordAdjustment(
    codeOrName: string,
    input: RecordAdjustmentInput,
    actor: { userId: string; userName: string },
  ): Promise<PayrollEntryDto> {
    const amountStr = toDbMoney(input.amount, 'amount');
    const salaryMonth = input.salaryMonth ?? input.date.slice(0, 7);

    return this.repo.withTransaction(async (txRepo) => {
      const lookup = await txRepo.findEmployeeByCodeOrName(codeOrName);
      if (!lookup) throw new NotFoundError('Employee not found.');
      const emp = await txRepo.findEmployeeByCodeForUpdate(lookup.code);
      if (!emp) throw new NotFoundError('Employee not found.');

      const db = txRepo.getDbExecutor();
      const entryNo = await nextDocumentSequence(db, 'PAYR', { padLength: 4 });
      const nextBal =
        input.type === 'Bonus'
          ? toDbMoney(addMoney(emp.currentBalance, amountStr))
          : toDbMoney(subMoney(emp.currentBalance, amountStr));

      const created = await txRepo.createEntry({
        entryNo,
        employeeId: emp.id,
        entryDate: input.date,
        salaryMonth,
        entryType: input.type,
        description: input.description,
        paymentMethod: null,
        reference: entryNo,
        inKindSource: null,
        commodityId: null,
        commodityCode: null,
        productId: null,
        productCode: null,
        itemName: null,
        itemQty: null,
        itemUnit: null,
        qtyInMann: null,
        credit: input.type === 'Bonus' ? amountStr : '0.00',
        debit: input.type === 'Deduction' ? amountStr : '0.00',
        runningBalance: nextBal,
        notes: input.notes ?? null,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      const refreshedEmp = await txRepo.resequenceEmployeeLedger(emp.id);
      const entries = await txRepo.listEntriesByEmployee(emp.id);
      const savedEntry = entries.find((e) => e.id === created.id) ?? created;
      return toEntryDto(savedEntry, refreshedEmp);
    });
  }

  async postMonthlySalaries(
    input: PostMonthlySalariesInput,
    actor: { userId: string; userName: string },
  ): Promise<{ postedCount: number; salaryMonth: string }> {
    return this.repo.withTransaction(async (txRepo) => {
      const db = txRepo.getDbExecutor();
      let postedCount = 0;

      for (const item of input.items) {
        const lookup = await txRepo.findEmployeeByCodeOrName(item.employeeCode);
        if (!lookup) {
          throw new NotFoundError(`Employee "${item.employeeCode}" not found.`);
        }
        const emp = await txRepo.findEmployeeByCodeForUpdate(lookup.code);
        if (!emp) {
          throw new NotFoundError(`Employee "${item.employeeCode}" not found.`);
        }
        if (emp.status !== 'Active') {
          throw new ConflictError(`Employee ${emp.code} (${emp.name}) is Inactive.`);
        }

        const alreadyPosted = await txRepo.hasRegularSalaryForMonth(emp.id, input.salaryMonth);
        if (alreadyPosted) {
          throw new ConflictError(
            `Regular salary for ${emp.name} (${emp.code}) is already posted for ${input.salaryMonth}. Record a Bonus / Deduction instead.`,
          );
        }

        const baseStr = toDbMoney(item.amount, 'amount');
        const bonusStr = toDbMoney(item.bonus, 'bonus');
        const dedStr = toDbMoney(item.deduction, 'deduction');

        if (compareDecimal(baseStr, 0) > 0) {
          const entryNo = await nextDocumentSequence(db, 'PAYR', { padLength: 4 });
          await txRepo.createEntry({
            entryNo,
            employeeId: emp.id,
            entryDate: input.date,
            salaryMonth: input.salaryMonth,
            entryType: 'Salary',
            description: `Monthly salary accrued (${input.salaryMonth})`,
            paymentMethod: null,
            reference: `${emp.code}-${input.salaryMonth}`,
            inKindSource: null,
            commodityId: null,
            commodityCode: null,
            productId: null,
            productCode: null,
            itemName: null,
            itemQty: null,
            itemUnit: null,
            qtyInMann: null,
            credit: baseStr,
            debit: '0.00',
            runningBalance: toDbMoney(addMoney(emp.currentBalance, baseStr)),
            notes: item.notes ?? null,
            recordedByUserId: actor.userId,
            recordedByName: actor.userName,
          });
          postedCount += 1;
        }

        if (compareDecimal(bonusStr, 0) > 0) {
          const entryNo = await nextDocumentSequence(db, 'PAYR', { padLength: 4 });
          await txRepo.createEntry({
            entryNo,
            employeeId: emp.id,
            entryDate: input.date,
            salaryMonth: input.salaryMonth,
            entryType: 'Bonus',
            description: `Bonus / Overtime (${input.salaryMonth})`,
            paymentMethod: null,
            reference: entryNo,
            inKindSource: null,
            commodityId: null,
            commodityCode: null,
            productId: null,
            productCode: null,
            itemName: null,
            itemQty: null,
            itemUnit: null,
            qtyInMann: null,
            credit: bonusStr,
            debit: '0.00',
            runningBalance: emp.currentBalance,
            notes: item.notes ?? null,
            recordedByUserId: actor.userId,
            recordedByName: actor.userName,
          });
        }

        if (compareDecimal(dedStr, 0) > 0) {
          const entryNo = await nextDocumentSequence(db, 'PAYR', { padLength: 4 });
          await txRepo.createEntry({
            entryNo,
            employeeId: emp.id,
            entryDate: input.date,
            salaryMonth: input.salaryMonth,
            entryType: 'Deduction',
            description: `Leave / Salary deduction (${input.salaryMonth})`,
            paymentMethod: null,
            reference: entryNo,
            inKindSource: null,
            commodityId: null,
            commodityCode: null,
            productId: null,
            productCode: null,
            itemName: null,
            itemQty: null,
            itemUnit: null,
            qtyInMann: null,
            credit: '0.00',
            debit: dedStr,
            runningBalance: emp.currentBalance,
            notes: item.notes ?? null,
            recordedByUserId: actor.userId,
            recordedByName: actor.userName,
          });
        }

        await txRepo.resequenceEmployeeLedger(emp.id);
      }

      return { postedCount, salaryMonth: input.salaryMonth };
    });
  }

  async updateEntry(entryNo: string, input: UpdatePayrollEntryInput): Promise<PayrollEntryDto> {
    const amountStr = toDbMoney(input.amount, 'amount');
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findEntryByNoForUpdate(entryNo);
      if (!existing) throw new NotFoundError('Payroll entry not found.');
      if (existing.entryType === 'Opening') {
        throw new ValidationError('Edit Opening Balance from the Employee profile modal.');
      }

      const emp = await txRepo.findEmployeeByIdForUpdate(existing.employeeId);
      if (!emp) throw new NotFoundError('Employee not found.');

      const isCredit = existing.entryType === 'Salary' || existing.entryType === 'Bonus';
      await txRepo.updateEntryById(existing.id, {
        entryDate: input.date,
        salaryMonth: input.salaryMonth,
        credit: isCredit ? amountStr : '0.00',
        debit: isCredit ? '0.00' : amountStr,
        paymentMethod:
          existing.entryType === 'Cash Payout'
            ? (input.method ?? existing.paymentMethod ?? 'Cash')
            : existing.paymentMethod,
        reference: input.reference || existing.reference,
        ...(input.description ? { description: input.description } : {}),
        notes: input.notes ?? null,
      });

      const refreshedEmp = await txRepo.resequenceEmployeeLedger(emp.id);
      const entries = await txRepo.listEntriesByEmployee(emp.id);
      const updated = entries.find((e) => e.id === existing.id) ?? existing;
      return toEntryDto(updated, refreshedEmp);
    });
  }

  async deleteEntry(
    entryNo: string,
    actor: { userId: string; userName: string },
  ): Promise<{ deletedEntryNo: string }> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findEntryByNoForUpdate(entryNo);
      if (!existing) throw new NotFoundError('Payroll entry not found.');
      if (existing.entryType === 'Opening') {
        throw new ValidationError(
          'Cannot delete Opening entry directly; set Opening Balance to 0 in Edit Employee.',
        );
      }

      const emp = await txRepo.findEmployeeByIdForUpdate(existing.employeeId);
      if (!emp) throw new NotFoundError('Employee not found.');

      const db = txRepo.getDbExecutor();
      const todayIso = toIsoDate(new Date());

      if (existing.entryType === 'In-Kind Goods') {
        if (existing.inKindSource === 'aarat' && existing.commodityCode && existing.qtyInMann) {
          const commoditiesRepo = new DrizzleCommoditiesRepository(db);
          const cmd = await commoditiesRepo.findByCodeForUpdate(existing.commodityCode);
          if (cmd) {
            const restored = toDbMann(
              parseDecimal(cmd.availMann).plus(parseDecimal(existing.qtyInMann)),
            );
            await commoditiesRepo.updateStockAndAvgRate(cmd.id, restored, cmd.avgRatePerMann);
            const removed = await commoditiesRepo.tryDeleteMovementsByReference(
              [cmd.id],
              existing.entryNo,
            );
            if (!removed) {
              const movNo = await nextDocumentSequence(db, 'CMOV', { padLength: 4 });
              await commoditiesRepo.createMovement({
                movementNo: movNo,
                commodityId: cmd.id,
                commodityCode: cmd.code,
                movementDate: todayIso,
                referenceNo: existing.entryNo,
                type: 'Reversal',
                partyOrDescription: `Deleted payroll issue ${existing.entryNo} (${emp.name})`,
                qtyChangeMann: existing.qtyInMann,
                balanceAfterMann: restored,
                createdByUserId: actor.userId,
              });
            }
          }
        } else if (existing.inKindSource === 'store' && existing.productCode && existing.itemQty) {
          const productsRepo = new DrizzleProductsRepository(db);
          const prod = await productsRepo.findByCodeForUpdate(existing.productCode);
          if (prod) {
            const restored = toDbQty(
              parseDecimal(prod.availableQty).plus(parseDecimal(existing.itemQty)),
            );
            await productsRepo.updateStockAndPurchasePrice(
              prod.id,
              restored,
              prod.purchasePrice,
            );
            const removed = await productsRepo.tryDeleteMovementsByReference(
              [prod.id],
              existing.entryNo,
            );
            if (!removed) {
              const movNo = await nextDocumentSequence(db, 'MOV', { padLength: 4 });
              await productsRepo.createMovement({
                movementNo: movNo,
                productId: prod.id,
                productCode: prod.code,
                movementDate: todayIso,
                referenceNo: existing.entryNo,
                type: 'Reversal',
                partyOrDescription: `Deleted payroll issue ${existing.entryNo} (${emp.name})`,
                qtyIn: existing.itemQty,
                qtyOut: '0.000',
                balanceAfter: restored,
                createdByUserId: actor.userId,
              });
            }
          }
        }
      }

      await txRepo.deleteEntryById(existing.id);
      await txRepo.resequenceEmployeeLedger(emp.id);

      return { deletedEntryNo: existing.entryNo };
    });
  }
}

export const defaultPayrollService = new PayrollService();
