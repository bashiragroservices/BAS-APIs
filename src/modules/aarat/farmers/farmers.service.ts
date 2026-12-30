import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors/AppError.js';
import type { DbExecutor } from '../../../core/database/db.js';
import {
  addMoney,
  compareDecimal,
  mulMoney,
  parseDecimal,
  subMoney,
  toDbMoney,
  toDbQty,
  toMoneyNumber,
  toQtyNumber,
} from '../../../shared/money/money.js';
import { DrizzleAaratPurchasesRepository } from '../purchases/aaratPurchases.repository.js';
import { DrizzleProductsRepository } from '../../store/products/products.repository.js';
import type { StoredProduct } from '../../store/products/products.types.js';
import { nextDocumentSequence } from '../../../shared/numbering/sequence.js';
import {
  paginateArray,
  type PageSizeLimit,
  type PaginatedResult,
} from '../../../shared/pagination/pagination.js';
import {
  deriveInitials,
  formatDisplayDate,
  toIsoDate,
} from '../../../shared/types/common.js';
import type { KhataLedgerEntryDto } from '../../store/suppliers/suppliers.types.js';
import {
  defaultFarmersRepository,
  DrizzleFarmersRepository,
} from './farmers.repository.js';
import type {
  CreateFarmerInput,
  MakeFarmerPaymentInput,
  RecordFarmerRecoveryInput,
  SaveFarmerAdvanceInput,
  UpdateFarmerInput,
} from './farmers.schema.js';
import type {
  FarmerAdvanceDto,
  FarmerAdvanceType,
  FarmerDto,
  FarmerLedgerSummary,
  FarmerListSummary,
  StoredFarmer,
  StoredFarmerAdvance,
  StoredFarmerAdvanceItem,
} from './farmers.types.js';

export function toFarmerDto(
  row: StoredFarmer,
  summary?: {
    cashTotal?: number;
    itemsTotal?: number;
    openingBalanceType?: 'payable' | 'advance';
  },
): FarmerDto {
  const effectiveDate = row.lastPurchaseDate ?? row.createdAt;
  const isoDate = toIsoDate(effectiveDate);
  const openingNum = toMoneyNumber(row.openingBalance);
  const currentNum = toMoneyNumber(row.currentPayable);
  const inferredOpeningType: 'payable' | 'advance' =
    summary?.openingBalanceType ?? (openingNum > 0 && currentNum < 0 ? 'advance' : 'payable');

  return {
    code: row.code,
    initials: row.initials,
    name: row.name,
    ...(row.fatherName ? { fatherName: row.fatherName } : {}),
    ...(row.cnic ? { cnic: row.cnic } : {}),
    phone: row.phone,
    village: row.village,
    ...(row.tehsil ? { tehsil: row.tehsil } : {}),
    openingBalance: openingNum,
    openingBalanceType: inferredOpeningType,
    currentPayable: currentNum,
    totalCashAdvanced: summary?.cashTotal ?? 0,
    totalItemsAdvanced: summary?.itemsTotal ?? 0,
    lastPurchase: formatDisplayDate(isoDate),
    isoDate,
    status: row.status,
    ...(row.notes ? { notes: row.notes } : {}),
  };
}

function toAdvanceDto(
  adv: StoredFarmerAdvance,
  items: StoredFarmerAdvanceItem[],
  farmer: { code: string; name: string },
): FarmerAdvanceDto {
  return {
    id: adv.advanceNo,
    advanceNo: adv.advanceNo,
    farmerCode: farmer.code,
    farmerName: farmer.name,
    date: formatDisplayDate(adv.advanceDate),
    isoDate: adv.advanceDate,
    advanceType: adv.advanceType,
    seasonLabel: adv.seasonLabel,
    cashAmount: toMoneyNumber(adv.cashAmount),
    itemsAmount: toMoneyNumber(adv.itemsAmount),
    totalAmount: toMoneyNumber(adv.totalAmount),
    ...(adv.paymentMethod ? { paymentMethod: adv.paymentMethod } : {}),
    reference: adv.reference,
    ...(adv.notes ? { notes: adv.notes } : {}),
    recordedBy: adv.recordedByName,
    items: items.map((item) => ({
      id: item.id,
      source: item.source,
      productCode: item.productCode,
      itemName: item.itemName,
      category: item.category,
      packing: item.packing,
      unit: item.unit,
      qty: toQtyNumber(item.qty),
      unitRate: toMoneyNumber(item.unitRate),
      lineTotal: toMoneyNumber(item.lineTotal),
    })),
  };
}

export class FarmersService {
  private readonly repo: DrizzleFarmersRepository;

  constructor(repo: DrizzleFarmersRepository = defaultFarmersRepository) {
    this.repo = repo;
  }

  async list(options?: {
    search?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<FarmerDto[]> {
    const rows = await this.repo.list(options);
    const { advanceTotals, openingTypes } = await this.repo.getFarmerSummaries(rows.map((r) => r.id));
    return rows.map((r) => {
      const adv = advanceTotals.get(r.id);
      const openType = openingTypes.get(r.id);
      return toFarmerDto(r, {
        cashTotal: adv?.cashTotal ?? 0,
        itemsTotal: adv?.itemsTotal ?? 0,
        ...(openType ? { openingBalanceType: openType } : {}),
      });
    });
  }

  async listPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    balance?: 'all' | 'advance' | 'due' | 'zero' | undefined;
    status?: 'all' | 'Active' | 'Inactive' | undefined;
    date?: string | undefined;
  }): Promise<PaginatedResult<FarmerDto, FarmerListSummary>> {
    const farmers = await this.list();
    const summary: FarmerListSummary = {
      count: farmers.length,
      totalAdvanceReceivable: farmers.reduce(
        (s, f) => s + (f.currentPayable < 0 ? Math.abs(f.currentPayable) : 0),
        0,
      ),
      totalPayable: farmers.reduce(
        (s, f) => s + (f.currentPayable > 0 ? f.currentPayable : 0),
        0,
      ),
      totalAdvancedAllTime: farmers.reduce(
        (s, f) => s + (f.totalCashAdvanced ?? 0) + (f.totalItemsAdvanced ?? 0),
        0,
      ),
      advanceCount: farmers.filter((f) => f.currentPayable < 0).length,
      dueCount: farmers.filter((f) => f.currentPayable > 0).length,
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const bal = options.balance ?? 'all';
    const st = options.status ?? 'all';
    const dt = options.date?.trim() ?? '';

    const filtered = farmers.filter((f) => {
      const okQ =
        !q ||
        f.name.toLowerCase().includes(q) ||
        f.phone.includes(q) ||
        f.village.toLowerCase().includes(q) ||
        f.code.toLowerCase().includes(q);
      const okBal =
        bal === 'all' ||
        (bal === 'advance'
          ? f.currentPayable < 0
          : bal === 'due'
            ? f.currentPayable > 0
            : f.currentPayable === 0);
      const okSt = st === 'all' || f.status === st;
      const okDt = !dt || f.isoDate === dt;
      return okQ && okBal && okSt && okDt;
    });

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async getByCode(code: string): Promise<FarmerDto> {
    const found = await this.repo.findByCodeOrName(code);
    if (!found) {
      throw new NotFoundError('Farmer not found.');
    }
    const { advanceTotals, openingTypes } = await this.repo.getFarmerSummaries([found.id]);
    const adv = advanceTotals.get(found.id);
    const openType = openingTypes.get(found.id);
    return toFarmerDto(found, {
      cashTotal: adv?.cashTotal ?? 0,
      itemsTotal: adv?.itemsTotal ?? 0,
      ...(openType ? { openingBalanceType: openType } : {}),
    });
  }

  private async getEnrichedFarmerInTx(
    txRepo: DrizzleFarmersRepository,
    row: StoredFarmer,
  ): Promise<FarmerDto> {
    const { advanceTotals, openingTypes } = await txRepo.getFarmerSummaries([row.id]);
    const adv = advanceTotals.get(row.id);
    const openType = openingTypes.get(row.id);
    return toFarmerDto(row, {
      cashTotal: adv?.cashTotal ?? 0,
      itemsTotal: adv?.itemsTotal ?? 0,
      ...(openType ? { openingBalanceType: openType } : {}),
    });
  }

  async create(input: CreateFarmerInput, recordedByName: string): Promise<FarmerDto> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const code =
        input.code?.trim().toUpperCase() ||
        (await nextDocumentSequence(tx, 'FRM', { padLength: 3 }));
      const openingStr = toDbMoney(input.openingBalance, 'openingBalance');
      const now = new Date();
      const hasOpening = compareDecimal(openingStr, 0) > 0;
      const openingDate = input.openingDate ?? toIsoDate(now);
      const openingTs = new Date(`${openingDate}T12:00:00Z`);
      const isAdvance = input.openingBalanceType === 'advance';
      const initialCurrentStr =
        hasOpening && isAdvance ? toDbMoney(parseDecimal(openingStr).neg()) : openingStr;

      const created = await txRepo.create({
        code,
        initials: deriveInitials(input.name),
        name: input.name,
        fatherName: input.fatherName ?? null,
        cnic: input.cnic ?? null,
        phone: input.phone,
        village: input.village,
        tehsil: input.tehsil ?? null,
        openingBalance: openingStr,
        currentPayable: initialCurrentStr,
        lastPurchaseDate: hasOpening ? openingTs : null,
        status: input.status,
        notes: input.notes ?? null,
      });

      if (hasOpening) {
        await txRepo.createKhataEntry({
          farmerId: created.id,
          entryDate: openingDate,
          referenceNo: code,
          entryType: 'Opening',
          description: isAdvance
            ? 'Opening farmer advance receivable (prior cash/items)'
            : 'Opening farmer payable balance',
          deductions: '0.00',
          debit: isAdvance ? openingStr : '0.00',
          credit: isAdvance ? '0.00' : openingStr,
          runningBalance: initialCurrentStr,
          method: null,
          recordedByName,
        });
      }

      return toFarmerDto(created, {
        cashTotal: 0,
        itemsTotal: 0,
        openingBalanceType: isAdvance ? 'advance' : 'payable',
      });
    });
  }

  async update(code: string, input: UpdateFarmerInput, actorName = 'Owner'): Promise<FarmerDto> {
    return this.repo.withTransaction(async (_tx, txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(code);
      if (!existing) {
        throw new NotFoundError('Farmer not found.');
      }

      let updated = await txRepo.updateMetadata(existing.id, {
        name: input.name,
        fatherName: input.fatherName ?? null,
        cnic: input.cnic ?? null,
        phone: input.phone,
        village: input.village,
        tehsil: input.tehsil ?? null,
        status: input.status,
        notes: input.notes ?? null,
      });

      if (input.openingBalance !== undefined) {
        const nextOpenStr = toDbMoney(input.openingBalance, 'openingBalance');
        const { openingTypes } = await txRepo.getFarmerSummaries([existing.id]);
        const currentOpenType = openingTypes.get(existing.id) ?? 'payable';
        const nextOpenType = input.openingBalanceType ?? currentOpenType;
        if (nextOpenStr !== existing.openingBalance || nextOpenType !== currentOpenType) {
          updated = await txRepo.updateOpeningBalance(
            existing.id,
            nextOpenStr,
            nextOpenType,
            actorName,
          );
        }
      }

      return this.getEnrichedFarmerInTx(txRepo, updated);
    });
  }

  async makePayment(
    code: string,
    input: MakeFarmerPaymentInput,
    actor: { userId: string; userName: string },
  ): Promise<FarmerDto> {
    const amountStr = toDbMoney(input.amount, 'amount');

    return this.repo.withTransaction(async (tx, txRepo) => {
      const farmer = await txRepo.findByCodeForUpdate(code);
      if (!farmer) {
        throw new NotFoundError('Farmer not found.');
      }

      if (parseDecimal(farmer.currentPayable).lte(0)) {
        throw new ConflictError(
          'Farmer has no positive payable balance. Use Give Advance to issue money/items, or settle crop bills in Aarat Purchases.',
        );
      }

      if (compareDecimal(amountStr, farmer.currentPayable) > 0) {
        throw new ConflictError(
          `Payment of PKR ${amountStr} exceeds farmer payable balance of PKR ${farmer.currentPayable}.`,
        );
      }

      const unpaidAaratPurchases = await txRepo.sumPostedUnpaidPurchases(farmer.id);
      const unbilledOpening = subMoney(farmer.currentPayable, unpaidAaratPurchases);
      if (unbilledOpening.lte(0)) {
        throw new ConflictError(
          'Farmer payments against crop arrivals must be recorded in Aarat Purchases so crop bills update automatically.',
        );
      }
      if (compareDecimal(amountStr, unbilledOpening) > 0) {
        throw new ConflictError(
          `Only PKR ${toDbMoney(unbilledOpening)} of brought-forward opening balance can be settled directly. Pay the remaining PKR ${unpaidAaratPurchases} in Aarat Purchases.`,
        );
      }

      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.reference || paymentNo;

      await txRepo.createPayment({
        paymentNo,
        farmerId: farmer.id,
        purchaseId: null,
        paymentDate: input.date,
        amount: amountStr,
        method: input.method,
        reference: ref,
        notes: input.notes ?? null,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      await txRepo.createKhataEntry({
        farmerId: farmer.id,
        entryDate: input.date,
        referenceNo: ref,
        entryType: 'Payment',
        description: `Opening balance settlement via ${input.method}`,
        deductions: '0.00',
        debit: amountStr,
        credit: '0.00',
        runningBalance: '0.00',
        method: input.method,
        recordedByName: actor.userName,
      });

      const finalBal = await txRepo.resequenceKhataBalances(farmer.id);
      const updated = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        finalBal,
        new Date(`${input.date}T12:00:00Z`),
      );

      return this.getEnrichedFarmerInTx(txRepo, updated);
    });
  }

  async listAdvances(code?: string): Promise<FarmerAdvanceDto[]> {
    let farmerId: string | undefined;
    if (code) {
      const farmer = await this.repo.findByCodeOrName(code);
      if (!farmer) throw new NotFoundError('Farmer not found.');
      farmerId = farmer.id;
    }
    const { advances, itemsByAdvanceId, farmersById } = await this.repo.listAdvances(farmerId);
    return advances.map((adv) =>
      toAdvanceDto(
        adv,
        itemsByAdvanceId.get(adv.id) ?? [],
        farmersById.get(adv.farmerId) ?? { code: '', name: '' },
      ),
    );
  }

  private async prepareAndDeductAdvanceItems(
    tx: DbExecutor,
    txProductsRepo: DrizzleProductsRepository,
    farmer: StoredFarmer,
    advanceNo: string,
    advanceDate: string,
    inputItems: SaveFarmerAdvanceInput['items'],
    actorUserId: string,
  ): Promise<{
    preparedItems: Array<{
      source: 'store' | 'manual';
      productId: string | null;
      productCode: string;
      itemName: string;
      category: string;
      packing: string;
      unit: string;
      qty: string;
      unitRate: string;
      lineTotal: string;
    }>;
    itemsAmountStr: string;
  }> {
    const storeCodes = inputItems
      .filter((i) => i.source === 'store' && i.productCode.trim())
      .map((i) => i.productCode.trim().toUpperCase());

    const lockedProducts =
      storeCodes.length > 0 ? await txProductsRepo.findByCodesForUpdate(storeCodes) : [];
    const productByCode = new Map<string, StoredProduct>();
    for (const p of lockedProducts) {
      productByCode.set(p.code.toUpperCase(), p);
    }

    // Check aggregated store qty per product code before deducting
    const requestedByCode = new Map<string, ReturnType<typeof parseDecimal>>();
    for (const line of inputItems) {
      if (line.source !== 'store') continue;
      const codeKey = line.productCode.trim().toUpperCase();
      const prod = productByCode.get(codeKey);
      if (!prod) {
        throw new NotFoundError(`Store product "${line.productCode}" not found.`);
      }
      if (prod.status !== 'Active') {
        throw new ConflictError(`Store product "${prod.code}" is Inactive.`);
      }
      const nextReq = (requestedByCode.get(codeKey) ?? parseDecimal(0)).plus(
        parseDecimal(toDbQty(line.qty, 'qty')),
      );
      requestedByCode.set(codeKey, nextReq);
    }

    for (const [codeKey, reqDec] of requestedByCode.entries()) {
      const prod = productByCode.get(codeKey);
      if (!prod) continue;
      if (parseDecimal(prod.availableQty).lt(reqDec)) {
        throw new ConflictError(
          `Insufficient store stock for ${prod.name} (${prod.code}). Available: ${prod.availableQty} ${prod.unit}, requested: ${toDbQty(reqDec)} ${prod.unit}.`,
        );
      }
    }

    const preparedItems: Array<{
      source: 'store' | 'manual';
      productId: string | null;
      productCode: string;
      itemName: string;
      category: string;
      packing: string;
      unit: string;
      qty: string;
      unitRate: string;
      lineTotal: string;
    }> = [];
    let itemsTotalDec = parseDecimal(0);

    for (const line of inputItems) {
      const qtyStr = toDbQty(line.qty, 'qty');
      const rateStr = toDbMoney(line.unitRate, 'unitRate');
      const lineTotalStr = toDbMoney(mulMoney(qtyStr, rateStr));
      itemsTotalDec = itemsTotalDec.plus(parseDecimal(lineTotalStr));

      if (line.source === 'store') {
        const prod = productByCode.get(line.productCode.trim().toUpperCase());
        if (!prod) continue;
        const nextAvail = toDbQty(parseDecimal(prod.availableQty).minus(parseDecimal(qtyStr)));
        await txProductsRepo.updateStockAndPurchasePrice(prod.id, nextAvail, prod.purchasePrice);
        prod.availableQty = nextAvail;

        const movNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
        await txProductsRepo.createMovement({
          movementNo: movNo,
          productId: prod.id,
          productCode: prod.code,
          movementDate: advanceDate,
          referenceNo: advanceNo,
          type: 'Aarat Advance',
          partyOrDescription: `Farmer Advance — ${farmer.name} (${farmer.code})`,
          qtyIn: '0.000',
          qtyOut: qtyStr,
          balanceAfter: nextAvail,
          createdByUserId: actorUserId,
        });

        preparedItems.push({
          source: 'store',
          productId: prod.id,
          productCode: prod.code,
          itemName: prod.name,
          category: prod.category,
          packing: prod.packing,
          unit: prod.unit,
          qty: qtyStr,
          unitRate: rateStr,
          lineTotal: lineTotalStr,
        });
      } else {
        preparedItems.push({
          source: 'manual',
          productId: null,
          productCode: '',
          itemName: line.itemName.trim(),
          category: line.category.trim() || 'Other',
          packing: line.packing.trim(),
          unit: line.unit.trim() || 'Unit',
          qty: qtyStr,
          unitRate: rateStr,
          lineTotal: lineTotalStr,
        });
      }
    }

    return {
      preparedItems,
      itemsAmountStr: toDbMoney(itemsTotalDec),
    };
  }

  private async writeAdvanceKhataEntries(
    txRepo: DrizzleFarmersRepository,
    params: {
      farmerId: string;
      advanceNo: string;
      advanceDate: string;
      seasonLabel: string;
      cashAmountStr: string;
      itemsAmountStr: string;
      paymentMethod: string;
      items: Array<{ itemName: string; qty: string; unit: string }>;
      recordedByName: string;
    },
  ): Promise<void> {
    const seasonSuffix = params.seasonLabel ? ` [${params.seasonLabel}]` : '';
    if (compareDecimal(params.cashAmountStr, 0) > 0) {
      await txRepo.createKhataEntry({
        farmerId: params.farmerId,
        entryDate: params.advanceDate,
        referenceNo: params.advanceNo,
        entryType: 'Cash Advance',
        description: `Cash advance given via ${params.paymentMethod}${seasonSuffix}`,
        deductions: '0.00',
        debit: params.cashAmountStr,
        credit: '0.00',
        runningBalance: '0.00',
        method: params.paymentMethod,
        recordedByName: params.recordedByName,
      });
    }
    if (params.items.length > 0) {
      const summary = params.items
        .slice(0, 3)
        .map((i) => `${Number(i.qty)} ${i.unit} ${i.itemName}`)
        .join(', ');
      const extra = params.items.length > 3 ? ` +${params.items.length - 3} more` : '';
      await txRepo.createKhataEntry({
        farmerId: params.farmerId,
        entryDate: params.advanceDate,
        referenceNo: params.advanceNo,
        entryType: 'Items Advance',
        description: `Agri-inputs issued: ${summary}${extra}${seasonSuffix}`,
        deductions: '0.00',
        debit: params.itemsAmountStr,
        credit: '0.00',
        runningBalance: '0.00',
        method: null,
        recordedByName: params.recordedByName,
      });
    }
  }

  async recordAdvance(
    code: string,
    input: SaveFarmerAdvanceInput,
    actor: { userId: string; userName: string },
  ): Promise<{ advance: FarmerAdvanceDto; farmer: FarmerDto }> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const farmer = await txRepo.findByCodeForUpdate(code);
      if (!farmer) throw new NotFoundError('Farmer not found.');
      if (farmer.status !== 'Active') {
        throw new ConflictError(`Farmer ${farmer.code} is Inactive.`);
      }

      const advanceNo = await nextDocumentSequence(tx, 'FAV', { padLength: 4 });
      const txProductsRepo = new DrizzleProductsRepository(tx);

      const { preparedItems, itemsAmountStr } = await this.prepareAndDeductAdvanceItems(
        tx,
        txProductsRepo,
        farmer,
        advanceNo,
        input.date,
        input.items,
        actor.userId,
      );

      const cashAmountStr = toDbMoney(input.cashAmount, 'cashAmount');
      const totalAmountStr = toDbMoney(addMoney(cashAmountStr, itemsAmountStr));
      if (compareDecimal(totalAmountStr, 0) <= 0) {
        throw new ValidationError('Total advance amount must be greater than zero.');
      }

      const hasCash = compareDecimal(cashAmountStr, 0) > 0;
      const hasItems = preparedItems.length > 0;
      const advanceType: FarmerAdvanceType =
        hasCash && hasItems ? 'Mixed' : hasCash ? 'Cash' : 'Store Items';

      const created = await txRepo.createAdvanceRecord(
        {
          advanceNo,
          farmerId: farmer.id,
          advanceDate: input.date,
          advanceType,
          seasonLabel: input.seasonLabel,
          cashAmount: cashAmountStr,
          itemsAmount: itemsAmountStr,
          totalAmount: totalAmountStr,
          paymentMethod: hasCash ? input.paymentMethod : null,
          reference: input.reference || advanceNo,
          notes: input.notes ?? null,
          recordedByUserId: actor.userId,
          recordedByName: actor.userName,
        },
        preparedItems,
      );

      await this.writeAdvanceKhataEntries(txRepo, {
        farmerId: farmer.id,
        advanceNo,
        advanceDate: input.date,
        seasonLabel: input.seasonLabel,
        cashAmountStr,
        itemsAmountStr,
        paymentMethod: input.paymentMethod,
        items: preparedItems,
        recordedByName: actor.userName,
      });

      const finalBal = await txRepo.resequenceKhataBalances(farmer.id);
      const updatedFarmer = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        finalBal,
        new Date(`${input.date}T12:00:00Z`),
      );

      return {
        advance: toAdvanceDto(created.advance, created.items, {
          code: farmer.code,
          name: farmer.name,
        }),
        farmer: await this.getEnrichedFarmerInTx(txRepo, updatedFarmer),
      };
    });
  }

  private async restoreStoreItemsForAdvance(
    tx: DbExecutor,
    txProductsRepo: DrizzleProductsRepository,
    advanceNo: string,
    items: StoredFarmerAdvanceItem[],
    actorUserId: string,
  ): Promise<void> {
    const storeItems = items.filter((i) => i.source === 'store' && i.productId);
    if (storeItems.length === 0) return;

    const lockedProducts = await txProductsRepo.findByCodesForUpdate(
      storeItems.map((i) => i.productCode),
    );
    const productById = new Map<string, StoredProduct>();
    for (const p of lockedProducts) {
      productById.set(p.id, p);
    }

    const restoredIds: string[] = [];
    for (const item of storeItems) {
      if (!item.productId) continue;
      const prod = productById.get(item.productId);
      if (!prod) continue;
      const nextAvail = toDbQty(parseDecimal(prod.availableQty).plus(parseDecimal(item.qty)));
      await txProductsRepo.updateStockAndPurchasePrice(prod.id, nextAvail, prod.purchasePrice);
      prod.availableQty = nextAvail;
      restoredIds.push(prod.id);
    }

    const removed = await txProductsRepo.tryDeleteMovementsByReference(restoredIds, advanceNo);
    if (!removed) {
      for (const item of storeItems) {
        if (!item.productId) continue;
        const prod = productById.get(item.productId);
        if (!prod) continue;
        const movNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
        await txProductsRepo.createMovement({
          movementNo: movNo,
          productId: prod.id,
          productCode: prod.code,
          movementDate: toIsoDate(new Date()),
          referenceNo: advanceNo,
          type: 'Reversal',
          partyOrDescription: `Advance ${advanceNo} edited/deleted — stock restored`,
          qtyIn: toDbQty(item.qty),
          qtyOut: '0.000',
          balanceAfter: prod.availableQty,
          createdByUserId: actorUserId,
        });
      }
    }
  }

  async updateAdvance(
    advanceNo: string,
    input: SaveFarmerAdvanceInput,
    actor: { userId: string; userName: string },
  ): Promise<{ advance: FarmerAdvanceDto; farmer: FarmerDto }> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const existing = await txRepo.findAdvanceByNoForUpdate(advanceNo);
      if (!existing) throw new NotFoundError(`Farmer advance ${advanceNo} not found.`);
      if (existing.advance.advanceType === 'Cash Recovery') {
        throw new ConflictError('Cash Recovery entries cannot be edited as advance issues.');
      }

      const farmer = await txRepo.findByIdForUpdate(existing.advance.farmerId);
      if (!farmer) throw new NotFoundError('Farmer not found.');

      const txProductsRepo = new DrizzleProductsRepository(tx);
      await this.restoreStoreItemsForAdvance(
        tx,
        txProductsRepo,
        existing.advance.advanceNo,
        existing.items,
        actor.userId,
      );

      const { preparedItems, itemsAmountStr } = await this.prepareAndDeductAdvanceItems(
        tx,
        txProductsRepo,
        farmer,
        existing.advance.advanceNo,
        input.date,
        input.items,
        actor.userId,
      );

      const cashAmountStr = toDbMoney(input.cashAmount, 'cashAmount');
      const totalAmountStr = toDbMoney(addMoney(cashAmountStr, itemsAmountStr));
      if (compareDecimal(totalAmountStr, 0) <= 0) {
        throw new ValidationError('Total advance amount must be greater than zero.');
      }

      const hasCash = compareDecimal(cashAmountStr, 0) > 0;
      const hasItems = preparedItems.length > 0;
      const advanceType: FarmerAdvanceType =
        hasCash && hasItems ? 'Mixed' : hasCash ? 'Cash' : 'Store Items';

      const updatedAdv = await txRepo.replaceAdvanceRecord(
        existing.advance.id,
        {
          advanceDate: input.date,
          advanceType,
          seasonLabel: input.seasonLabel,
          cashAmount: cashAmountStr,
          itemsAmount: itemsAmountStr,
          totalAmount: totalAmountStr,
          paymentMethod: hasCash ? input.paymentMethod : null,
          reference: input.reference || existing.advance.advanceNo,
          notes: input.notes ?? null,
        },
        preparedItems,
      );

      await txRepo.deleteKhataEntriesByReference(farmer.id, existing.advance.advanceNo);
      await this.writeAdvanceKhataEntries(txRepo, {
        farmerId: farmer.id,
        advanceNo: existing.advance.advanceNo,
        advanceDate: input.date,
        seasonLabel: input.seasonLabel,
        cashAmountStr,
        itemsAmountStr,
        paymentMethod: input.paymentMethod,
        items: preparedItems,
        recordedByName: actor.userName,
      });

      const finalBal = await txRepo.resequenceKhataBalances(farmer.id);
      const updatedFarmer = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        finalBal,
        new Date(`${input.date}T12:00:00Z`),
      );

      return {
        advance: toAdvanceDto(updatedAdv.advance, updatedAdv.items, {
          code: farmer.code,
          name: farmer.name,
        }),
        farmer: await this.getEnrichedFarmerInTx(txRepo, updatedFarmer),
      };
    });
  }

  async deleteAdvance(
    advanceNo: string,
    actor: { userId: string; userName: string },
  ): Promise<{ deletedNo: string; farmer: FarmerDto }> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const existing = await txRepo.findAdvanceByNoForUpdate(advanceNo);
      if (!existing) throw new NotFoundError(`Farmer advance ${advanceNo} not found.`);

      const farmer = await txRepo.findByIdForUpdate(existing.advance.farmerId);
      if (!farmer) throw new NotFoundError('Farmer not found.');

      const txProductsRepo = new DrizzleProductsRepository(tx);
      await this.restoreStoreItemsForAdvance(
        tx,
        txProductsRepo,
        existing.advance.advanceNo,
        existing.items,
        actor.userId,
      );

      await txRepo.deleteKhataEntriesByReference(farmer.id, existing.advance.advanceNo);
      await txRepo.deleteAdvanceRecord(existing.advance.id);

      const finalBal = await txRepo.resequenceKhataBalances(farmer.id);
      const updatedFarmer = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        finalBal,
        new Date(),
      );

      return {
        deletedNo: existing.advance.advanceNo,
        farmer: await this.getEnrichedFarmerInTx(txRepo, updatedFarmer),
      };
    });
  }

  async recordCashRecovery(
    code: string,
    input: RecordFarmerRecoveryInput,
    actor: { userId: string; userName: string },
  ): Promise<{ advance: FarmerAdvanceDto; farmer: FarmerDto }> {
    const amountStr = toDbMoney(input.amount, 'amount');
    return this.repo.withTransaction(async (tx, txRepo) => {
      const farmer = await txRepo.findByCodeForUpdate(code);
      if (!farmer) throw new NotFoundError('Farmer not found.');

      const curDec = parseDecimal(farmer.currentPayable);
      if (curDec.gte(0)) {
        throw new ConflictError(
          'Farmer does not owe an advance balance to recover. Balance is currently settled or payable to the farmer.',
        );
      }
      if (parseDecimal(amountStr).gt(curDec.abs())) {
        throw new ConflictError(
          `Recovery of PKR ${amountStr} exceeds farmer advance receivable of PKR ${toDbMoney(curDec.abs())}.`,
        );
      }

      const advanceNo = await nextDocumentSequence(tx, 'FAV', { padLength: 4 });
      const seasonSuffix = input.seasonLabel ? ` [${input.seasonLabel}]` : '';
      const created = await txRepo.createAdvanceRecord(
        {
          advanceNo,
          farmerId: farmer.id,
          advanceDate: input.date,
          advanceType: 'Cash Recovery',
          seasonLabel: input.seasonLabel,
          cashAmount: amountStr,
          itemsAmount: '0.00',
          totalAmount: amountStr,
          paymentMethod: input.method,
          reference: input.reference || advanceNo,
          notes: input.notes ?? null,
          recordedByUserId: actor.userId,
          recordedByName: actor.userName,
        },
        [],
      );

      await txRepo.createKhataEntry({
        farmerId: farmer.id,
        entryDate: input.date,
        referenceNo: advanceNo,
        entryType: 'Cash Recovery',
        description: `Advance cash recovery from farmer via ${input.method}${seasonSuffix}`,
        deductions: '0.00',
        debit: '0.00',
        credit: amountStr,
        runningBalance: '0.00',
        method: input.method,
        recordedByName: actor.userName,
      });

      const finalBal = await txRepo.resequenceKhataBalances(farmer.id);
      const updatedFarmer = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        finalBal,
        new Date(`${input.date}T12:00:00Z`),
      );

      return {
        advance: toAdvanceDto(created.advance, [], { code: farmer.code, name: farmer.name }),
        farmer: await this.getEnrichedFarmerInTx(txRepo, updatedFarmer),
      };
    });
  }

  async getLedger(code: string): Promise<KhataLedgerEntryDto[]> {
    const farmer = await this.repo.findByCodeOrName(code);
    if (!farmer) {
      throw new NotFoundError('Farmer not found.');
    }
    return this.repo.listLedgerEntries(farmer.id, farmer.code);
  }

  async getLedgerPaginated(
    code: string,
    options: {
      from?: string | undefined;
      to?: string | undefined;
      type?: string | undefined;
      search?: string | undefined;
      page: number;
      limit: PageSizeLimit;
    },
  ): Promise<PaginatedResult<KhataLedgerEntryDto, FarmerLedgerSummary>> {
    const farmer = await this.repo.findByCodeOrName(code);
    if (!farmer) {
      throw new NotFoundError('Farmer not found.');
    }
    const allEntries = await this.repo.listLedgerEntries(farmer.id, farmer.code);
    const q = (options.search ?? '').trim().toLowerCase();
    const ty = options.type ?? 'all';
    const f = options.from?.trim() ?? '';
    const t = options.to?.trim() ?? '';

    const filtered = allEntries.filter((e) => {
      const okFrom = !f || !e.isoDate || e.isoDate >= f;
      const okTo = !t || !e.isoDate || e.isoDate <= t;
      const okType =
        ty === 'all' ||
        (ty === 'Aarat Purchase' && e.reference.startsWith('ARP')) ||
        (ty === 'Cash Advance' && e.type === 'Cash Advance') ||
        (ty === 'Items Advance' && e.type === 'Items Advance') ||
        (ty === 'Cash Recovery' && e.type === 'Cash Recovery') ||
        (ty === 'Payment' && (e.type === 'Payment' || e.reference.startsWith('PAY-'))) ||
        (ty === 'Opening' && e.type === 'Opening');
      const okQ =
        !q || e.reference.toLowerCase().includes(q) || e.description.toLowerCase().includes(q);
      return okFrom && okTo && okType && okQ;
    });

    const summary: FarmerLedgerSummary = {
      cropProceeds: allEntries
        .filter((e) => e.reference.startsWith('ARP') && e.credit > 0)
        .reduce((s, e) => s + e.credit, 0),
      sumDebit: filtered.reduce((s, e) => s + e.debit, 0),
      sumCredit: filtered.reduce((s, e) => s + e.credit, 0),
      closingBalance:
        filtered.length > 0
          ? filtered[filtered.length - 1]!.runningBalance
          : toMoneyNumber(farmer.currentPayable),
    };

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async deleteFarmer(code: string): Promise<{ deletedCode: string }> {
    return this.repo.withTransaction(async (_tx, txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(code);
      if (!existing) throw new NotFoundError('Farmer not found.');

      const hasRefs = await txRepo.hasTransactionReferences(existing.id);
      if (hasRefs) {
        throw new ConflictError(
          `Cannot delete farmer ${existing.code} because Aarat crop purchases, advances, or payments exist. Delete those entries first or set status to Inactive.`,
        );
      }

      await txRepo.deleteFarmerAndOpeningEntries(existing.id);
      return { deletedCode: existing.code };
    });
  }

  async updatePayment(
    code: string,
    paymentNo: string,
    input: MakeFarmerPaymentInput,
  ): Promise<FarmerDto> {
    const nextAmountStr = toDbMoney(input.amount, 'amount');
    return this.repo.withTransaction(async (tx, txRepo) => {
      const farmer = await txRepo.findByCodeForUpdate(code);
      if (!farmer) throw new NotFoundError('Farmer not found.');

      const payment = await txRepo.findPaymentByNoForUpdate(farmer.id, paymentNo);
      if (!payment) throw new NotFoundError('Farmer payment not found.');

      const delta = subMoney(nextAmountStr, payment.amount);
      if (payment.purchaseId) {
        const purchasesRepo = new DrizzleAaratPurchasesRepository(tx);
        const purchase = await purchasesRepo.findByIdOrNoForUpdate(payment.purchaseId);
        if (!purchase) throw new NotFoundError('Linked Aarat purchase not found.');
        const nextPaid = addMoney(purchase.paidAmount, delta);
        const maxAllowed = subMoney(purchase.netPayable, purchase.advanceAdjusted);
        if (nextPaid.lt(0) || nextPaid.gt(maxAllowed)) {
          throw new ConflictError(
            `Updated payment exceeds remaining cash payable on crop slip (PKR ${toDbMoney(maxAllowed)} after advance adjustment).`,
          );
        }
        await purchasesRepo.updatePaidAmount(purchase.id, toDbMoney(nextPaid));
      }

      await txRepo.updatePaymentRecord(payment.id, farmer.id, payment, {
        amount: nextAmountStr,
        date: input.date,
        method: input.method,
        reference: input.reference || payment.paymentNo,
        notes: input.notes ?? null,
      });

      const finalBal = await txRepo.resequenceKhataBalances(farmer.id);
      const updated = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        finalBal,
        new Date(`${input.date}T12:00:00Z`),
      );
      return this.getEnrichedFarmerInTx(txRepo, updated);
    });
  }

  async deletePayment(code: string, paymentNo: string): Promise<FarmerDto> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const farmer = await txRepo.findByCodeForUpdate(code);
      if (!farmer) throw new NotFoundError('Farmer not found.');

      const payment = await txRepo.findPaymentByNoForUpdate(farmer.id, paymentNo);
      if (!payment) throw new NotFoundError('Farmer payment not found.');

      if (payment.purchaseId) {
        const purchasesRepo = new DrizzleAaratPurchasesRepository(tx);
        const purchase = await purchasesRepo.findByIdOrNoForUpdate(payment.purchaseId);
        if (purchase) {
          const nextPaid = subMoney(purchase.paidAmount, payment.amount);
          await purchasesRepo.updatePaidAmount(
            purchase.id,
            toDbMoney(nextPaid.lt(0) ? 0 : nextPaid),
          );
        }
      }

      await txRepo.deletePaymentRecord(farmer.id, payment);
      const finalBal = await txRepo.resequenceKhataBalances(farmer.id);
      const updated = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        finalBal,
        new Date(),
      );
      return this.getEnrichedFarmerInTx(txRepo, updated);
    });
  }
}

export const defaultFarmersService = new FarmersService();
