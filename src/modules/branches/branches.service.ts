import type { DbExecutor } from '../../core/database/db.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../core/errors/AppError.js';
import {
  calculateWeightedAverageCost,
  compareDecimal,
  mulMoney,
  parseDecimal,
  revertWeightedAverageCost,
  subMoney,
  sumMoney,
  toDbMoney,
  toDbQty,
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
import { DrizzleProductsRepository } from '../store/products/products.repository.js';
import type { StoredProduct } from '../store/products/products.types.js';
import {
  defaultBranchesRepository,
  DrizzleBranchesRepository,
  type BranchAggregateRow,
} from './branches.repository.js';
import type {
  BranchPaymentInput,
  CreateBranchInput,
  CreateBranchTransferInput,
  UpdateBranchInput,
} from './branches.schema.js';
import type {
  BranchDto,
  BranchKhataEntryDto,
  BranchKhataEntryType,
  BranchListSummary,
  BranchPaymentDto,
  BranchStockBalanceDto,
  BranchTransferDirection,
  BranchTransferDto,
  StoredBranch,
  StoredBranchStockBalance,
  StoredBranchTransfer,
  StoredBranchTransferItem,
} from './branches.types.js';

function mapBranchDto(row: StoredBranch, agg?: BranchAggregateRow): BranchDto {
  const effectiveDate = row.lastTxDate ?? row.createdAt;
  const isoDate = toIsoDate(effectiveDate);
  return {
    code: row.code,
    initials: row.initials,
    name: row.name,
    managerName: row.managerName,
    phone: row.phone,
    address: row.address,
    openingBalance: toMoneyNumber(row.openingBalance),
    currentBalance: toMoneyNumber(row.currentBalance),
    lastTx: formatDisplayDate(isoDate),
    isoDate,
    status: row.status,
    notes: row.notes,
    stockItemsCount: agg?.stockItemsCount ?? 0,
    stockTotalQty: toQtyNumber(agg?.stockTotalQty ?? '0.000'),
    stockTotalValue: toMoneyNumber(agg?.stockTotalValue ?? '0.00'),
    pendingRequestsCount: agg?.pendingRequestsCount ?? 0,
    staffCount: agg?.staffCount ?? 0,
    monthlyPayrollTotal: toMoneyNumber(agg?.monthlyPayrollTotal ?? '0.00'),
  };
}

function mapStockDto(row: StoredBranchStockBalance, branch: StoredBranch): BranchStockBalanceDto {
  const qtyNum = toQtyNumber(row.availableQty);
  const rateNum = toMoneyNumber(row.avgUnitRate);
  const valNum = toMoneyNumber(mulMoney(row.availableQty, row.avgUnitRate));
  return {
    id: row.id,
    branchCode: branch.code,
    branchName: branch.name,
    managerName: branch.managerName,
    branchPhone: branch.phone,
    productCode: row.productCode,
    productName: row.productName,
    category: row.category,
    packing: row.packing,
    unit: row.unit,
    availableQty: qtyNum,
    avgUnitRate: rateNum,
    stockValue: valNum,
    lastTransferDate: row.lastTransferDate ? formatDisplayDate(row.lastTransferDate) : '—',
  };
}

function mapTransferDto(
  header: StoredBranchTransfer,
  items: StoredBranchTransferItem[],
): BranchTransferDto {
  return {
    id: header.transferNo,
    transferNo: header.transferNo,
    branchCode: header.branchCode,
    branchName: header.branchName,
    direction: header.direction,
    date: formatDisplayDate(header.transferDate),
    isoDate: header.transferDate,
    status: header.status,
    itemsCount: header.itemsCount,
    totalAmount: toMoneyNumber(header.totalAmount),
    ...(header.reason ? { reason: header.reason } : {}),
    ...(header.notes ? { notes: header.notes } : {}),
    items: items.map((item) => ({
      id: item.id,
      productCode: item.productCode,
      productName: item.productName,
      category: item.category,
      packing: item.packing,
      unit: item.unit,
      qty: toQtyNumber(item.qty),
      rate: toMoneyNumber(item.rate),
      lineTotal: toMoneyNumber(item.lineTotal),
    })),
  };
}

function normalizeKhataType(raw: string): BranchKhataEntryType {
  if (
    raw === 'Opening' ||
    raw === 'Stock Dispatch' ||
    raw === 'Stock Return' ||
    raw === 'Payment' ||
    raw === 'Adjustment' ||
    raw === 'Reversal'
  ) {
    return raw;
  }
  return 'Adjustment';
}

export class BranchesService {
  private readonly repo: DrizzleBranchesRepository;

  constructor(repo: DrizzleBranchesRepository = defaultBranchesRepository) {
    this.repo = repo;
  }

  private async lockBranchOrThrow(
    txRepo: DrizzleBranchesRepository,
    codeOrName: string,
  ): Promise<StoredBranch> {
    const lookup = await txRepo.findByCodeOrName(codeOrName);
    if (!lookup) {
      throw new NotFoundError('Branch not found.');
    }
    const locked = await txRepo.findByIdForUpdate(lookup.id);
    if (!locked) {
      throw new NotFoundError('Branch not found.');
    }
    return locked;
  }

  async list(search?: string): Promise<BranchDto[]> {
    const rows = await this.repo.list(search);
    const currentMonth = toIsoDate(new Date()).slice(0, 7);
    const aggMap = await this.repo.getBranchAggregates(
      rows.map((r) => r.id),
      currentMonth,
    );
    return rows.map((r) => mapBranchDto(r, aggMap.get(r.id)));
  }

  async listPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    status?: 'all' | 'Active' | 'Inactive' | undefined;
    dueOnly?: boolean | undefined;
  }): Promise<PaginatedResult<BranchDto, BranchListSummary>> {
    const all = await this.list();
    const active = all.filter((b) => b.status === 'Active');
    const summary: BranchListSummary = {
      totalBranches: all.length,
      activeCount: active.length,
      stockValue: all.reduce((s, b) => s + b.stockTotalValue, 0),
      totalReceivable: all.reduce((s, b) => s + Math.max(0, b.currentBalance), 0),
      totalMonthlyPayroll: all.reduce((s, b) => s + b.monthlyPayrollTotal, 0),
      dueBranchesCount: all.filter((b) => b.currentBalance > 0).length,
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const st = options.status ?? 'all';
    const dueOnly = Boolean(options.dueOnly);

    const filtered = all.filter((b) => {
      const okSearch =
        !q ||
        b.code.toLowerCase().includes(q) ||
        b.name.toLowerCase().includes(q) ||
        b.managerName.toLowerCase().includes(q) ||
        b.phone.toLowerCase().includes(q) ||
        b.address.toLowerCase().includes(q);
      const okStatus = st === 'all' || b.status === st;
      const okDue = !dueOnly || b.currentBalance > 0;
      return okSearch && okStatus && okDue;
    });

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async getByCode(codeOrName: string): Promise<BranchDto> {
    const found = await this.repo.findByCodeOrName(codeOrName);
    if (!found) {
      throw new NotFoundError('Branch not found.');
    }
    const currentMonth = toIsoDate(new Date()).slice(0, 7);
    const aggMap = await this.repo.getBranchAggregates([found.id], currentMonth);
    return mapBranchDto(found, aggMap.get(found.id));
  }

  async create(
    input: CreateBranchInput,
    actor: { userId: string; userName: string },
  ): Promise<BranchDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const db = txRepo.getDbExecutor();
      const code = await nextDocumentSequence(db, 'BRN', { padLength: 3 });
      const openAmtStr = toDbMoney(input.openingBalance, 'openingBalance');
      const hasOpening = compareDecimal(openAmtStr, 0) > 0;
      const isAdvance = input.openingBalanceType === 'advance';
      const signedOpeningStr = hasOpening
        ? isAdvance
          ? toDbMoney(subMoney('0.00', openAmtStr))
          : openAmtStr
        : '0.00';

      const todayIso = toIsoDate(new Date());
      const created = await txRepo.createBranch({
        code,
        initials: deriveInitials(input.name),
        name: input.name,
        managerName: input.managerName.trim(),
        phone: input.phone,
        address: input.address,
        openingBalance: signedOpeningStr,
        currentBalance: signedOpeningStr,
        lastTxDate: hasOpening ? new Date() : null,
        status: input.status,
        notes: input.notes?.trim() || null,
      });

      if (hasOpening) {
        await txRepo.createKhataEntry({
          branchId: created.id,
          entryDate: todayIso,
          referenceNo: code,
          entryType: 'Opening',
          description: isAdvance
            ? 'Opening branch advance credit'
            : 'Opening stock receivable from branch',
          debit: isAdvance ? '0.00' : openAmtStr,
          credit: isAdvance ? openAmtStr : '0.00',
          runningBalance: signedOpeningStr,
          method: null,
          recordedByName: actor.userName,
        });
      }

      return mapBranchDto(created);
    });
  }

  async update(
    codeOrName: string,
    input: UpdateBranchInput,
    actor: { userId: string; userName: string },
  ): Promise<BranchDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const locked = await this.lockBranchOrThrow(txRepo, codeOrName);
      let updated = await txRepo.updateMetadata(locked.id, {
        initials: deriveInitials(input.name),
        name: input.name,
        managerName: input.managerName.trim(),
        phone: input.phone,
        address: input.address,
        status: input.status,
        notes: input.notes?.trim() || null,
      });

      if (input.openingBalance !== undefined) {
        const openAmtStr = toDbMoney(input.openingBalance, 'openingBalance');
        const hasOpening = compareDecimal(openAmtStr, 0) > 0;
        const type =
          input.openingBalanceType ??
          (parseDecimal(locked.openingBalance).lt(0) ? 'advance' : 'receivable');
        const nextSignedStr = hasOpening
          ? type === 'advance'
            ? toDbMoney(subMoney('0.00', openAmtStr))
            : openAmtStr
          : '0.00';

        if (nextSignedStr !== locked.openingBalance) {
          await txRepo.updateOpeningBalanceValue(locked.id, nextSignedStr);
          const openingEntry = await txRepo.findOpeningKhataEntryForUpdate(locked.id);
          if (openingEntry) {
            if (!hasOpening) {
              await txRepo.deleteKhataEntryById(openingEntry.id);
            } else {
              await txRepo.updateKhataEntryById(openingEntry.id, {
                debit: type === 'advance' ? '0.00' : openAmtStr,
                credit: type === 'advance' ? openAmtStr : '0.00',
                description:
                  type === 'advance'
                    ? 'Opening branch advance credit'
                    : 'Opening stock receivable from branch',
              });
            }
          } else if (hasOpening) {
            await txRepo.createKhataEntry({
              branchId: locked.id,
              entryDate: toIsoDate(locked.createdAt),
              referenceNo: locked.code,
              entryType: 'Opening',
              description:
                type === 'advance'
                  ? 'Opening branch advance credit'
                  : 'Opening stock receivable from branch',
              debit: type === 'advance' ? '0.00' : openAmtStr,
              credit: type === 'advance' ? openAmtStr : '0.00',
              runningBalance: nextSignedStr,
              method: null,
              recordedByName: actor.userName,
            });
          }

          const nextBal = await txRepo.resequenceKhataBalances(locked.id);
          updated = await txRepo.updateBalanceAndLastTx(locked.id, nextBal, new Date());
        }
      }

      const currentMonth = toIsoDate(new Date()).slice(0, 7);
      const aggMap = await txRepo.getBranchAggregates([updated.id], currentMonth);
      return mapBranchDto(updated, aggMap.get(updated.id));
    });
  }

  async toggleStatus(codeOrName: string): Promise<BranchDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const locked = await this.lockBranchOrThrow(txRepo, codeOrName);
      const nextStatus = locked.status === 'Active' ? 'Inactive' : 'Active';
      const updated = await txRepo.toggleStatus(locked.id, nextStatus);
      const currentMonth = toIsoDate(new Date()).slice(0, 7);
      const aggMap = await txRepo.getBranchAggregates([updated.id], currentMonth);
      return mapBranchDto(updated, aggMap.get(updated.id));
    });
  }

  async remove(codeOrName: string): Promise<{ deletedCode: string }> {
    return this.repo.withTransaction(async (txRepo) => {
      const locked = await this.lockBranchOrThrow(txRepo, codeOrName);
      const hasRefs = await txRepo.hasTransactionReferences(locked.id);
      if (hasRefs) {
        throw new ConflictError(
          `Branch ${locked.code} (${locked.name}) has stock transfers or payments recorded and cannot be deleted. Mark it Inactive instead.`,
        );
      }
      await txRepo.deleteBranchAndOpening(locked.id);
      return { deletedCode: locked.code };
    });
  }

  async getBranchStock(codeOrName: string): Promise<BranchStockBalanceDto[]> {
    const branch = await this.repo.findByCodeOrName(codeOrName);
    if (!branch) {
      throw new NotFoundError('Branch not found.');
    }
    const rows = await this.repo.listStockByBranch(branch.id);
    return rows.map((row) => mapStockDto(row, branch));
  }

  async getStockAvailability(productCode?: string): Promise<BranchStockBalanceDto[]> {
    const rows = await this.repo.listAvailableStockAcrossBranches(productCode);
    return rows.map((r) => mapStockDto(r.balance, r.branch));
  }

  async listTransfers(filters?: {
    branchCode?: string;
    direction?: 'all' | 'dispatch' | 'request';
    status?: 'all' | 'Pending' | 'Fulfilled' | 'Cancelled';
  }): Promise<BranchTransferDto[]> {
    let branchId: string | undefined;
    if (filters?.branchCode) {
      const branch = await this.repo.findByCodeOrName(filters.branchCode);
      if (!branch) throw new NotFoundError('Branch not found.');
      branchId = branch.id;
    }

    const { transfers, itemsByTransferId } = await this.repo.listTransfers({
      ...(branchId ? { branchId } : {}),
      ...(filters?.direction ? { direction: filters.direction } : {}),
      ...(filters?.status ? { status: filters.status } : {}),
    });

    return transfers.map((t) => mapTransferDto(t, itemsByTransferId.get(t.id) ?? []));
  }

  private async applyTransferStockAndKhataEffects(params: {
    tx: DbExecutor;
    txRepo: DrizzleBranchesRepository;
    txProductsRepo: DrizzleProductsRepository;
    branch: StoredBranch;
    transferNo: string;
    direction: BranchTransferDirection;
    transferDate: string;
    items: Array<{
      productId: string;
      productCode: string;
      productName: string;
      category: string;
      packing: string;
      unit: string;
      qty: string;
      rate: string;
      lineTotal: string;
    }>;
    totalAmountStr: string;
    actor: { userId: string; userName: string };
  }): Promise<void> {
    const {
      tx,
      txRepo,
      txProductsRepo,
      branch,
      transferNo,
      direction,
      transferDate,
      items,
      totalAmountStr,
      actor,
    } = params;

    const productCodes = items.map((i) => i.productCode);
    const lockedProducts = await txProductsRepo.findByCodesForUpdate(productCodes);
    const productByCode = new Map<string, StoredProduct>();
    for (const p of lockedProducts) {
      productByCode.set(p.code.toUpperCase(), p);
    }

    if (direction === 'dispatch') {
      // Check Main Store stock sufficiency per product (supporting multiple lines of same product)
      const reqByCode = new Map<string, ReturnType<typeof parseDecimal>>();
      for (const item of items) {
        const key = item.productCode.toUpperCase();
        reqByCode.set(key, (reqByCode.get(key) ?? parseDecimal(0)).plus(parseDecimal(item.qty)));
      }
      for (const [code, reqQty] of reqByCode.entries()) {
        const prod = productByCode.get(code);
        if (!prod || parseDecimal(prod.availableQty).lt(reqQty)) {
          throw new ConflictError(
            `Insufficient Main Store stock for ${code}. Available: ${prod?.availableQty ?? '0.000'}, requested: ${toDbQty(reqQty)}.`,
          );
        }
      }

      for (const item of items) {
        const key = item.productCode.toUpperCase();
        const prod = productByCode.get(key);
        if (!prod) continue;

        const nextMainQty = toDbQty(parseDecimal(prod.availableQty).minus(parseDecimal(item.qty)));
        const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
          prod.id,
          nextMainQty,
          prod.purchasePrice,
        );
        productByCode.set(key, updatedProd);

        const movNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
        await txProductsRepo.createMovement({
          movementNo: movNo,
          productId: prod.id,
          productCode: prod.code,
          movementDate: transferDate,
          referenceNo: transferNo,
          type: 'Branch Dispatch',
          partyOrDescription: `Dispatched to ${branch.name} (${branch.code})`,
          qtyIn: '0.000',
          qtyOut: toDbQty(item.qty),
          balanceAfter: nextMainQty,
          createdByUserId: actor.userId,
        });

        const existingBranchStock = await txRepo.findStockBalanceForUpdate(branch.id, prod.id);
        const oldQty = existingBranchStock?.availableQty ?? '0.000';
        const oldRate = existingBranchStock?.avgUnitRate ?? item.rate;
        const nextBranchQty = toDbQty(parseDecimal(oldQty).plus(parseDecimal(item.qty)));
        const nextBranchRate = toDbMoney(
          calculateWeightedAverageCost(oldQty, oldRate, item.qty, item.rate),
        );

        await txRepo.upsertStockBalance({
          branchId: branch.id,
          productId: prod.id,
          productCode: prod.code,
          productName: prod.name,
          category: prod.category,
          packing: prod.packing,
          unit: prod.unit,
          availableQty: nextBranchQty,
          avgUnitRate: nextBranchRate,
          lastTransferDate: transferDate,
        });
      }

      await txRepo.createKhataEntry({
        branchId: branch.id,
        entryDate: transferDate,
        referenceNo: transferNo,
        entryType: 'Stock Dispatch',
        description: `Stock supplied to ${branch.name} (${items.length} items)`,
        debit: totalAmountStr,
        credit: '0.00',
        runningBalance: '0.00',
        method: null,
        recordedByName: actor.userName,
      });
    } else {
      // Direction === 'request': Pull stock from Branch -> Main Store
      const reqByCode = new Map<string, ReturnType<typeof parseDecimal>>();
      for (const item of items) {
        const key = item.productCode.toUpperCase();
        reqByCode.set(key, (reqByCode.get(key) ?? parseDecimal(0)).plus(parseDecimal(item.qty)));
      }
      for (const [code, reqQty] of reqByCode.entries()) {
        const prod = productByCode.get(code);
        if (!prod) {
          throw new NotFoundError(`Product ${code} not found.`);
        }
        const bStock = await txRepo.findStockBalanceForUpdate(branch.id, prod.id);
        if (!bStock || parseDecimal(bStock.availableQty).lt(reqQty)) {
          throw new ConflictError(
            `Insufficient stock at ${branch.name} (${branch.code}) for ${code}. Branch available: ${bStock?.availableQty ?? '0.000'}, requested: ${toDbQty(reqQty)}.`,
          );
        }
      }

      for (const item of items) {
        const key = item.productCode.toUpperCase();
        const prod = productByCode.get(key);
        if (!prod) continue;

        const bStock = await txRepo.findStockBalanceForUpdate(branch.id, prod.id);
        if (!bStock) {
          throw new ConflictError(`Branch ${branch.code} holds no stock for ${prod.code}.`);
        }

        const nextBranchQty = toDbQty(
          parseDecimal(bStock.availableQty).minus(parseDecimal(item.qty)),
        );
        await txRepo.upsertStockBalance({
          branchId: branch.id,
          productId: prod.id,
          productCode: prod.code,
          productName: prod.name,
          category: prod.category,
          packing: prod.packing,
          unit: prod.unit,
          availableQty: nextBranchQty,
          avgUnitRate: bStock.avgUnitRate,
          lastTransferDate: transferDate,
        });

        const nextMainQty = toDbQty(parseDecimal(prod.availableQty).plus(parseDecimal(item.qty)));
        const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
          prod.id,
          nextMainQty,
          prod.purchasePrice,
        );
        productByCode.set(key, updatedProd);

        const movNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
        await txProductsRepo.createMovement({
          movementNo: movNo,
          productId: prod.id,
          productCode: prod.code,
          movementDate: transferDate,
          referenceNo: transferNo,
          type: 'Branch Return',
          partyOrDescription: `Requested & received from ${branch.name} (${branch.code})`,
          qtyIn: toDbQty(item.qty),
          qtyOut: '0.000',
          balanceAfter: nextMainQty,
          createdByUserId: actor.userId,
        });
      }

      await txRepo.createKhataEntry({
        branchId: branch.id,
        entryDate: transferDate,
        referenceNo: transferNo,
        entryType: 'Stock Return',
        description: `Stock returned to Head Office from ${branch.name} (${items.length} items)`,
        debit: '0.00',
        credit: totalAmountStr,
        runningBalance: '0.00',
        method: null,
        recordedByName: actor.userName,
      });
    }

    const nextBal = await txRepo.resequenceKhataBalances(branch.id);
    await txRepo.updateBalanceAndLastTx(branch.id, nextBal, new Date(`${transferDate}T12:00:00Z`));
  }

  async createTransfer(
    branchCode: string,
    direction: BranchTransferDirection,
    input: CreateBranchTransferInput,
    actor: { userId: string; userName: string },
  ): Promise<BranchTransferDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const tx = txRepo.getDbExecutor();
      const txProductsRepo = new DrizzleProductsRepository(tx);
      const branch = await this.lockBranchOrThrow(txRepo, branchCode);
      if (branch.status !== 'Active') {
        throw new ConflictError(`Branch ${branch.code} (${branch.name}) is Inactive.`);
      }

      const codes = input.items.map((i) => i.productCode.trim().toUpperCase());
      const lockedProducts = await txProductsRepo.findByCodesForUpdate(codes);
      const productByCode = new Map<string, StoredProduct>();
      for (const p of lockedProducts) {
        productByCode.set(p.code.toUpperCase(), p);
      }

      const preparedItems: Array<{
        productId: string;
        productCode: string;
        productName: string;
        category: string;
        packing: string;
        unit: string;
        qty: string;
        rate: string;
        lineTotal: string;
      }> = [];

      for (const line of input.items) {
        const key = line.productCode.trim().toUpperCase();
        const prod = productByCode.get(key);
        if (!prod) {
          throw new NotFoundError(`Product "${key}" not found.`);
        }
        const existingBranchStock =
          direction === 'request'
            ? await txRepo.findStockBalanceForUpdate(branch.id, prod.id)
            : null;
        const defaultRate =
          direction === 'request' && existingBranchStock
            ? existingBranchStock.avgUnitRate
            : Number(prod.salePrice) > 0
              ? prod.salePrice
              : prod.purchasePrice;

        const qtyStr = toDbQty(line.qty, 'qty');
        const rateStr = toDbMoney(line.rate ?? defaultRate, 'rate');
        const lineTotalStr = toDbMoney(mulMoney(qtyStr, rateStr));

        preparedItems.push({
          productId: prod.id,
          productCode: prod.code,
          productName: prod.name,
          category: prod.category,
          packing: prod.packing,
          unit: prod.unit,
          qty: qtyStr,
          rate: rateStr,
          lineTotal: lineTotalStr,
        });
      }

      const totalAmountStr = toDbMoney(sumMoney(preparedItems.map((i) => i.lineTotal)));
      const prefix = direction === 'dispatch' ? 'BTR' : 'BREQ';
      const transferNo = await nextDocumentSequence(tx, prefix, { padLength: 4 });
      const status = input.fulfillNow ? 'Fulfilled' : 'Pending';
      const now = new Date();

      const saved = await txRepo.createTransferWithItems(
        {
          transferNo,
          branchId: branch.id,
          branchCode: branch.code,
          branchName: branch.name,
          direction,
          transferDate: input.date,
          status,
          itemsCount: preparedItems.length,
          totalAmount: totalAmountStr,
          reason: input.reason?.trim() || null,
          notes: input.notes?.trim() || null,
          fulfilledAt: status === 'Fulfilled' ? now : null,
          cancelledAt: null,
          createdByUserId: actor.userId,
        },
        preparedItems,
      );

      if (status === 'Fulfilled') {
        await this.applyTransferStockAndKhataEffects({
          tx,
          txRepo,
          txProductsRepo,
          branch,
          transferNo,
          direction,
          transferDate: input.date,
          items: preparedItems,
          totalAmountStr,
          actor,
        });
      }

      return mapTransferDto(saved.header, saved.items);
    });
  }

  async fulfillTransfer(
    transferNo: string,
    actor: { userId: string; userName: string },
  ): Promise<BranchTransferDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const tx = txRepo.getDbExecutor();
      const txProductsRepo = new DrizzleProductsRepository(tx);
      const transfer = await txRepo.findTransferByNoForUpdate(transferNo);
      if (!transfer) {
        throw new NotFoundError('Branch transfer not found.');
      }
      if (transfer.status !== 'Pending') {
        throw new ConflictError(
          `Only Pending transfers/requests can be fulfilled (current: ${transfer.status}).`,
        );
      }

      const branch = await this.lockBranchOrThrow(txRepo, transfer.branchCode);
      const items = await txRepo.listTransferItems(transfer.id);
      if (items.length === 0) {
        throw new ValidationError('Transfer contains no items.');
      }

      await this.applyTransferStockAndKhataEffects({
        tx,
        txRepo,
        txProductsRepo,
        branch,
        transferNo: transfer.transferNo,
        direction: transfer.direction,
        transferDate: toIsoDate(new Date()),
        items,
        totalAmountStr: transfer.totalAmount,
        actor,
      });

      const updated = await txRepo.updateTransferStatus(transfer.id, 'Fulfilled', {
        fulfilledAt: new Date(),
      });
      return mapTransferDto(updated, items);
    });
  }

  async cancelTransfer(transferNo: string): Promise<BranchTransferDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const transfer = await txRepo.findTransferByNoForUpdate(transferNo);
      if (!transfer) {
        throw new NotFoundError('Branch transfer not found.');
      }
      if (transfer.status !== 'Pending') {
        throw new ConflictError(
          `Only Pending requests can be cancelled (current: ${transfer.status}). Delete a fulfilled transfer to roll it back.`,
        );
      }
      const items = await txRepo.listTransferItems(transfer.id);
      const updated = await txRepo.updateTransferStatus(transfer.id, 'Cancelled', {
        cancelledAt: new Date(),
      });
      return mapTransferDto(updated, items);
    });
  }

  async deleteTransfer(
    transferNo: string,
    actor: { userId: string; userName: string },
  ): Promise<{ deletedTransferNo: string }> {
    return this.repo.withTransaction(async (txRepo) => {
      const tx = txRepo.getDbExecutor();
      const txProductsRepo = new DrizzleProductsRepository(tx);
      const transfer = await txRepo.findTransferByNoForUpdate(transferNo);
      if (!transfer) {
        throw new NotFoundError('Branch transfer not found.');
      }

      if (transfer.status !== 'Fulfilled') {
        await txRepo.deleteTransferById(transfer.id);
        return { deletedTransferNo: transfer.transferNo };
      }

      const branch = await this.lockBranchOrThrow(txRepo, transfer.branchCode);
      const items = await txRepo.listTransferItems(transfer.id);
      const productCodes = items.map((i) => i.productCode);
      const lockedProducts =
        productCodes.length > 0 ? await txProductsRepo.findByCodesForUpdate(productCodes) : [];
      const productByCode = new Map<string, StoredProduct>();
      for (const p of lockedProducts) {
        productByCode.set(p.code.toUpperCase(), p);
      }

      if (transfer.direction === 'dispatch') {
        // Reverting dispatch: Branch must still have qty >= dispatched qty
        const qtyByCode = new Map<string, ReturnType<typeof parseDecimal>>();
        for (const item of items) {
          const key = item.productCode.toUpperCase();
          qtyByCode.set(key, (qtyByCode.get(key) ?? parseDecimal(0)).plus(parseDecimal(item.qty)));
        }
        for (const [code, qty] of qtyByCode.entries()) {
          const prod = productByCode.get(code);
          if (!prod) continue;
          const bStock = await txRepo.findStockBalanceForUpdate(branch.id, prod.id);
          if (!bStock || parseDecimal(bStock.availableQty).lt(qty)) {
            throw new ConflictError(
              `Cannot delete dispatch ${transfer.transferNo}: ${branch.code} only has ${bStock?.availableQty ?? '0.000'} of ${code} remaining.`,
            );
          }
        }

        for (const item of items) {
          const key = item.productCode.toUpperCase();
          const prod = productByCode.get(key);
          if (!prod) continue;
          const bStock = await txRepo.findStockBalanceForUpdate(branch.id, prod.id);
          if (bStock) {
            const nextBranchQty = toDbQty(
              parseDecimal(bStock.availableQty).minus(parseDecimal(item.qty)),
            );
            const nextAvg = toDbMoney(
              revertWeightedAverageCost(
                bStock.availableQty,
                bStock.avgUnitRate,
                item.qty,
                item.rate,
              ),
            );
            await txRepo.upsertStockBalance({
              branchId: branch.id,
              productId: prod.id,
              productCode: prod.code,
              productName: prod.name,
              category: prod.category,
              packing: prod.packing,
              unit: prod.unit,
              availableQty: nextBranchQty,
              avgUnitRate: nextAvg,
              lastTransferDate: toIsoDate(new Date()),
            });
          }

          const nextMainQty = toDbQty(parseDecimal(prod.availableQty).plus(parseDecimal(item.qty)));
          const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
            prod.id,
            nextMainQty,
            prod.purchasePrice,
          );
          productByCode.set(key, updatedProd);
        }
      } else {
        // Reverting branch stock return: Main Store must still have qty >= returned qty
        const qtyByCode = new Map<string, ReturnType<typeof parseDecimal>>();
        for (const item of items) {
          const key = item.productCode.toUpperCase();
          qtyByCode.set(key, (qtyByCode.get(key) ?? parseDecimal(0)).plus(parseDecimal(item.qty)));
        }
        for (const [code, qty] of qtyByCode.entries()) {
          const prod = productByCode.get(code);
          if (!prod || parseDecimal(prod.availableQty).lt(qty)) {
            throw new ConflictError(
              `Cannot delete branch return ${transfer.transferNo}: Main Store only has ${prod?.availableQty ?? '0.000'} of ${code} remaining.`,
            );
          }
        }

        for (const item of items) {
          const key = item.productCode.toUpperCase();
          const prod = productByCode.get(key);
          if (!prod) continue;
          const nextMainQty = toDbQty(
            parseDecimal(prod.availableQty).minus(parseDecimal(item.qty)),
          );
          const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
            prod.id,
            nextMainQty,
            prod.purchasePrice,
          );
          productByCode.set(key, updatedProd);

          const bStock = await txRepo.findStockBalanceForUpdate(branch.id, prod.id);
          const nextBranchQty = toDbQty(
            parseDecimal(bStock?.availableQty ?? '0.000').plus(parseDecimal(item.qty)),
          );
          await txRepo.upsertStockBalance({
            branchId: branch.id,
            productId: prod.id,
            productCode: prod.code,
            productName: prod.name,
            category: prod.category,
            packing: prod.packing,
            unit: prod.unit,
            availableQty: nextBranchQty,
            avgUnitRate: bStock?.avgUnitRate ?? item.rate,
            lastTransferDate: toIsoDate(new Date()),
          });
        }
      }

      const productIds = lockedProducts.map((p) => p.id);
      if (productIds.length > 0) {
        const removed = await txProductsRepo.tryDeleteMovementsByReference(
          productIds,
          transfer.transferNo,
        );
        if (!removed) {
          const todayIso = toIsoDate(new Date());
          for (const item of items) {
            const prod = productByCode.get(item.productCode.toUpperCase());
            if (!prod) continue;
            const movNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
            await txProductsRepo.createMovement({
              movementNo: movNo,
              productId: prod.id,
              productCode: prod.code,
              movementDate: todayIso,
              referenceNo: transfer.transferNo,
              type: 'Reversal',
              partyOrDescription: `Deleted branch transfer ${transfer.transferNo}`,
              qtyIn: transfer.direction === 'dispatch' ? toDbQty(item.qty) : '0.000',
              qtyOut: transfer.direction === 'request' ? toDbQty(item.qty) : '0.000',
              balanceAfter: prod.availableQty,
              createdByUserId: actor.userId,
            });
          }
        }
      }

      await txRepo.deleteKhataEntriesByReference(branch.id, transfer.transferNo);
      const nextBal = await txRepo.resequenceKhataBalances(branch.id);
      await txRepo.updateBalanceAndLastTx(branch.id, nextBal, new Date());
      await txRepo.deleteTransferById(transfer.id);

      return { deletedTransferNo: transfer.transferNo };
    });
  }

  async listKhataLedger(branchCode: string): Promise<BranchKhataEntryDto[]> {
    const branch = await this.repo.findByCodeOrName(branchCode);
    if (!branch) {
      throw new NotFoundError('Branch not found.');
    }
    const rows = await this.repo.listKhataEntries(branch.id);
    return rows.map((row) => ({
      id: row.id,
      branchCode: branch.code,
      date: formatDisplayDate(row.entryDate),
      isoDate: row.entryDate,
      reference: row.referenceNo,
      type: normalizeKhataType(row.entryType),
      description: row.description,
      debit: toMoneyNumber(row.debit),
      credit: toMoneyNumber(row.credit),
      runningBalance: toMoneyNumber(row.runningBalance),
      ...(row.method ? { method: row.method } : {}),
      recordedBy: row.recordedByName,
    }));
  }

  async listPayments(branchCode: string): Promise<BranchPaymentDto[]> {
    const branch = await this.repo.findByCodeOrName(branchCode);
    if (!branch) {
      throw new NotFoundError('Branch not found.');
    }
    const rows = await this.repo.listPaymentsByBranch(branch.id);
    return rows.map((p) => ({
      id: p.paymentNo,
      branchCode: branch.code,
      branchName: branch.name,
      date: formatDisplayDate(p.paymentDate),
      isoDate: p.paymentDate,
      amount: toMoneyNumber(p.amount),
      method: p.method as BranchPaymentDto['method'],
      reference: p.reference,
      ...(p.notes ? { notes: p.notes } : {}),
      recordedBy: p.recordedByName,
    }));
  }

  async recordPayment(
    branchCode: string,
    input: BranchPaymentInput,
    actor: { userId: string; userName: string },
  ): Promise<{ branch: BranchDto; paymentNo: string }> {
    const amountStr = toDbMoney(input.amount, 'amount');
    return this.repo.withTransaction(async (txRepo) => {
      const branch = await this.lockBranchOrThrow(txRepo, branchCode);
      const db = txRepo.getDbExecutor();
      const paymentNo = await nextDocumentSequence(db, 'BPAY', { padLength: 4 });
      const ref = input.reference.trim() || paymentNo;

      await txRepo.createPayment({
        paymentNo,
        branchId: branch.id,
        paymentDate: input.date,
        amount: amountStr,
        method: input.method,
        reference: ref,
        notes: input.notes?.trim() || null,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      await txRepo.createKhataEntry({
        branchId: branch.id,
        entryDate: input.date,
        referenceNo: ref,
        entryType: 'Payment',
        description: `Amount received from ${branch.name} via ${input.method}${input.notes?.trim() ? ` — ${input.notes.trim()}` : ''}`,
        debit: '0.00',
        credit: amountStr,
        runningBalance: '0.00',
        method: input.method,
        recordedByName: actor.userName,
      });

      const nextBal = await txRepo.resequenceKhataBalances(branch.id);
      const updated = await txRepo.updateBalanceAndLastTx(
        branch.id,
        nextBal,
        new Date(`${input.date}T12:00:00Z`),
      );
      const currentMonth = toIsoDate(new Date()).slice(0, 7);
      const aggMap = await txRepo.getBranchAggregates([updated.id], currentMonth);
      return {
        branch: mapBranchDto(updated, aggMap.get(updated.id)),
        paymentNo,
      };
    });
  }

  async updatePayment(
    branchCode: string,
    paymentNo: string,
    input: BranchPaymentInput,
  ): Promise<BranchDto> {
    const amountStr = toDbMoney(input.amount, 'amount');
    return this.repo.withTransaction(async (txRepo) => {
      const branch = await this.lockBranchOrThrow(txRepo, branchCode);
      const existingPay = await txRepo.findPaymentByNoForUpdate(branch.id, paymentNo);
      if (!existingPay) {
        throw new NotFoundError('Branch payment record not found.');
      }

      const nextRef = input.reference.trim() || existingPay.paymentNo;
      await txRepo.updatePayment(existingPay.id, {
        paymentDate: input.date,
        amount: amountStr,
        method: input.method,
        reference: nextRef,
        notes: input.notes?.trim() || null,
      });

      const khataRow = await txRepo.findPaymentKhataEntry(
        branch.id,
        existingPay.paymentNo,
        existingPay.reference,
      );
      if (khataRow) {
        await txRepo.updateKhataEntryById(khataRow.id, {
          entryDate: input.date,
          referenceNo: nextRef,
          credit: amountStr,
          method: input.method,
          description: `Amount received from ${branch.name} via ${input.method}${input.notes?.trim() ? ` — ${input.notes.trim()}` : ''}`,
        });
      }

      const nextBal = await txRepo.resequenceKhataBalances(branch.id);
      const updated = await txRepo.updateBalanceAndLastTx(
        branch.id,
        nextBal,
        new Date(`${input.date}T12:00:00Z`),
      );
      const currentMonth = toIsoDate(new Date()).slice(0, 7);
      const aggMap = await txRepo.getBranchAggregates([updated.id], currentMonth);
      return mapBranchDto(updated, aggMap.get(updated.id));
    });
  }

  async deletePayment(branchCode: string, paymentNo: string): Promise<BranchDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const branch = await this.lockBranchOrThrow(txRepo, branchCode);
      const existingPay = await txRepo.findPaymentByNoForUpdate(branch.id, paymentNo);
      if (!existingPay) {
        throw new NotFoundError('Branch payment record not found.');
      }

      await txRepo.deletePayment(existingPay.id);
      const khataRow = await txRepo.findPaymentKhataEntry(
        branch.id,
        existingPay.paymentNo,
        existingPay.reference,
      );
      if (khataRow) {
        await txRepo.deleteKhataEntryById(khataRow.id);
      }

      const nextBal = await txRepo.resequenceKhataBalances(branch.id);
      const updated = await txRepo.updateBalanceAndLastTx(branch.id, nextBal, new Date());
      const currentMonth = toIsoDate(new Date()).slice(0, 7);
      const aggMap = await txRepo.getBranchAggregates([updated.id], currentMonth);
      return mapBranchDto(updated, aggMap.get(updated.id));
    });
  }
}

export const defaultBranchesService = new BranchesService();
