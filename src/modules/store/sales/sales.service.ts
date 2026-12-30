import type { DbExecutor } from '../../../core/database/db.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors/AppError.js';
import {
  addMoney,
  compareDecimal,
  convertKgToMann,
  mulMoney,
  parseDecimal,
  subMoney,
  sumMoney,
  toDbMann,
  toDbMoney,
  toDbQty,
  toMannNumber,
  toMoneyNumber,
  toQtyNumber,
} from '../../../shared/money/money.js';
import { nextDocumentSequence } from '../../../shared/numbering/sequence.js';
import {
  paginateArray,
  type PageSizeLimit,
  type PaginatedResult,
} from '../../../shared/pagination/pagination.js';
import { formatDisplayDate, resolveDocumentIsoDate, toIsoDate } from '../../../shared/types/common.js';
import { DrizzleCommoditiesRepository } from '../../aarat/commodities/commodities.repository.js';
import type { StoredCommodity } from '../../aarat/commodities/commodities.types.js';
import { DrizzleFarmersRepository } from '../../aarat/farmers/farmers.repository.js';
import type { StoredFarmer } from '../../aarat/farmers/farmers.types.js';
import { DrizzleCustomersRepository } from '../customers/customers.repository.js';
import type { StoredCustomer } from '../customers/customers.types.js';
import { DrizzleProductsRepository } from '../products/products.repository.js';
import type { StoredProduct } from '../products/products.types.js';
import {
  defaultSalesRepository,
  DrizzleSalesRepository,
  type SaveSaleItemData,
} from './sales.repository.js';
import type { SalePaymentInput, SaveSaleInput } from './sales.schema.js';
import type {
  SaleBuyerType,
  SaleDivision,
  SaleItemDto,
  SaleListSummary,
  SalePaymentDto,
  SaleRecordDto,
  StoredSaleHeader,
  StoredSaleItem,
  StoredSalePayment,
} from './sales.types.js';

type DecimalVal = ReturnType<typeof parseDecimal>;

function minDec(a: DecimalVal, b: DecimalVal): DecimalVal {
  return a.lte(b) ? a : b;
}

function mapSaleItemDto(item: StoredSaleItem): SaleItemDto {
  return {
    id: item.id,
    itemSource: item.itemSource,
    productCode: item.productCode,
    ...(item.commodityCode ? { commodityCode: item.commodityCode } : {}),
    productName: item.productName,
    category: item.category,
    packing: item.packing,
    unit: item.unit,
    qty: item.itemSource === 'aarat' ? toMannNumber(item.qty) : toQtyNumber(item.qty),
    ...(item.qtyInMann !== null ? { qtyInMann: toMannNumber(item.qtyInMann) } : {}),
    rate: toMoneyNumber(item.rate),
    discount: toMoneyNumber(item.discount),
    lineTotal: toMoneyNumber(item.lineTotal),
  };
}

function mapSalePaymentDto(payment: StoredSalePayment): SalePaymentDto {
  return {
    id: payment.paymentNo,
    date: formatDisplayDate(payment.paymentDate),
    reference: payment.reference,
    method: payment.method,
    amount: toMoneyNumber(payment.amount),
    recordedBy: payment.recordedByName,
    ...(payment.notes ? { notes: payment.notes } : {}),
  };
}

function toSaleDto(
  header: StoredSaleHeader,
  items: StoredSaleItem[],
  payments: StoredSalePayment[],
): SaleRecordDto {
  return {
    id: header.saleNo,
    date: formatDisplayDate(header.saleDate),
    isoDate: header.saleDate,
    buyerType: header.buyerType,
    isWalkIn: header.isWalkIn,
    customerCode: header.customerCode,
    customerName: header.customerName,
    customerPhone: header.customerPhone,
    saleDivision: header.saleDivision,
    storePortion: toMoneyNumber(header.storePortion),
    aaratPortion: toMoneyNumber(header.aaratPortion),
    itemsCount: header.itemsCount,
    items: items.map(mapSaleItemDto),
    subtotal: toMoneyNumber(header.subtotal),
    discount: toMoneyNumber(header.discount),
    shippingFee: toMoneyNumber(header.shippingFee),
    cashGiven: toMoneyNumber(header.cashGiven),
    ...(header.cashGivenNotes ? { cashGivenNotes: header.cashGivenNotes } : {}),
    totalAmount: toMoneyNumber(header.totalAmount),
    advanceApplied: toMoneyNumber(header.advanceApplied),
    receivedAmount: toMoneyNumber(header.receivedAmount),
    status: header.status,
    ...(header.dispatchRef ? { dispatchRef: header.dispatchRef } : {}),
    ...(header.notes ? { notes: header.notes } : {}),
    payments: payments.map(mapSalePaymentDto),
  };
}

export function computeStoreSaleSummary(params: {
  grossLines: string[];
  lineDiscounts: string[];
  clientDiscount: number;
  clientSubtotalHint?: number | undefined;
  shippingFee?: number | undefined;
  cashGiven?: number | undefined;
}): {
  subtotalStr: string;
  discountStr: string;
  shippingFeeStr: string;
  goodsTotalStr: string;
  cashGivenStr: string;
  totalAmountStr: string;
} {
  const grossSubtotalDec = sumMoney(params.grossLines);
  const sumLineDiscountsDec = sumMoney(params.lineDiscounts);
  const inputDiscountStr = toDbMoney(params.clientDiscount, 'discount');
  const inputDiscountDec = parseDecimal(inputDiscountStr);
  const shippingFeeStr = toDbMoney(params.shippingFee ?? 0, 'shippingFee');
  const cashGivenStr = toDbMoney(params.cashGiven ?? 0, 'cashGiven');

  let combinedDiscountDec: DecimalVal;

  if (params.clientSubtotalHint !== undefined) {
    const hintStr = toDbMoney(params.clientSubtotalHint, 'subtotal');
    const hintDec = parseDecimal(hintStr);
    const matchesGross = hintDec.minus(grossSubtotalDec).abs().lte(1);

    if (matchesGross) {
      if (inputDiscountDec.lt(sumLineDiscountsDec)) {
        throw new ValidationError(
          `Header discount (PKR ${inputDiscountStr}) cannot be less than sum of line discounts (PKR ${toDbMoney(sumLineDiscountsDec)}).`,
        );
      }
      combinedDiscountDec = inputDiscountDec;
    } else {
      combinedDiscountDec = addMoney(sumLineDiscountsDec, inputDiscountDec);
    }
  } else {
    combinedDiscountDec = addMoney(sumLineDiscountsDec, inputDiscountDec);
  }

  if (combinedDiscountDec.gt(grossSubtotalDec)) {
    throw new ValidationError(
      `Total discount (PKR ${toDbMoney(combinedDiscountDec)}) cannot exceed gross subtotal (PKR ${toDbMoney(grossSubtotalDec)}).`,
    );
  }

  const netBeforeShipping = subMoney(grossSubtotalDec, combinedDiscountDec);
  const goodsTotalStr = toDbMoney(addMoney(netBeforeShipping, shippingFeeStr));
  return {
    subtotalStr: toDbMoney(grossSubtotalDec),
    discountStr: toDbMoney(combinedDiscountDec),
    shippingFeeStr,
    goodsTotalStr,
    cashGivenStr,
    totalAmountStr: toDbMoney(addMoney(goodsTotalStr, cashGivenStr)),
  };
}

function computeDivisionPortions(
  saleDivision: SaleDivision,
  totalAmountStr: string,
  storeNetLinesDec: DecimalVal,
  aaratNetLinesDec: DecimalVal,
): { storePortionStr: string; aaratPortionStr: string } {
  if (saleDivision === 'store') {
    return { storePortionStr: totalAmountStr, aaratPortionStr: '0.00' };
  }
  if (saleDivision === 'aarat') {
    return { storePortionStr: '0.00', aaratPortionStr: totalAmountStr };
  }
  const totalNet = storeNetLinesDec.plus(aaratNetLinesDec);
  const totalAmtDec = parseDecimal(totalAmountStr);
  const storeShare = totalNet.gt(0)
    ? parseDecimal(toDbMoney(totalAmtDec.times(storeNetLinesDec).div(totalNet)))
    : totalAmtDec;
  const clampedStore = minDec(storeShare, totalAmtDec);
  const aaratShare = subMoney(totalAmtDec, clampedStore);
  return {
    storePortionStr: toDbMoney(clampedStore),
    aaratPortionStr: toDbMoney(aaratShare),
  };
}

function allocateAcrossDivisions(
  amountDec: DecimalVal,
  storeCapDec: DecimalVal,
  aaratCapDec: DecimalVal,
  storeWeightDec: DecimalVal,
  aaratWeightDec: DecimalVal,
): { storeShareStr: string; aaratShareStr: string } {
  if (amountDec.lte(0)) {
    return { storeShareStr: '0.00', aaratShareStr: '0.00' };
  }
  if (aaratCapDec.lte(0) && aaratWeightDec.lte(0)) {
    return { storeShareStr: toDbMoney(amountDec), aaratShareStr: '0.00' };
  }
  if (storeCapDec.lte(0) && storeWeightDec.lte(0)) {
    return { storeShareStr: '0.00', aaratShareStr: toDbMoney(amountDec) };
  }

  const totalWeight = storeWeightDec.plus(aaratWeightDec);
  const proportionalStore = totalWeight.gt(0)
    ? parseDecimal(toDbMoney(amountDec.times(storeWeightDec).div(totalWeight)))
    : amountDec;

  let storeShare = minDec(proportionalStore, storeCapDec);
  let aaratShare = minDec(subMoney(amountDec, storeShare), aaratCapDec);
  const unallocated = subMoney(amountDec, addMoney(storeShare, aaratShare));
  if (unallocated.gt(0)) {
    const extraStore = minDec(unallocated, subMoney(storeCapDec, storeShare));
    storeShare = addMoney(storeShare, extraStore);
    const remAfterStore = subMoney(unallocated, extraStore);
    const extraAarat = minDec(remAfterStore, subMoney(aaratCapDec, aaratShare));
    aaratShare = addMoney(aaratShare, extraAarat);
  }

  return {
    storeShareStr: toDbMoney(storeShare),
    aaratShareStr: toDbMoney(aaratShare),
  };
}

async function resolveSaleBuyer(
  txCustomersRepo: DrizzleCustomersRepository,
  txFarmersRepo: DrizzleFarmersRepository,
  input: SaveSaleInput,
  requireActive: boolean,
): Promise<{
  buyerType: SaleBuyerType;
  customer: StoredCustomer | null;
  farmer: StoredFarmer | null;
  customerCode: string;
  customerName: string;
  customerPhone: string;
}> {
  const buyerType: SaleBuyerType = input.buyerType ?? (input.isWalkIn ? 'walkin' : 'customer');
  if (buyerType === 'walkin') {
    return {
      buyerType: 'walkin',
      customer: null,
      farmer: null,
      customerCode: 'WALK-IN',
      customerName: input.customerName.trim() || 'Walk-in Customer',
      customerPhone: input.customerPhone.trim(),
    };
  }
  if (buyerType === 'farmer') {
    const fCode = input.farmerCode.trim() || input.customerCode.trim();
    const farmerLookup = await txFarmersRepo.findByCodeOrName(fCode);
    if (!farmerLookup) {
      throw new NotFoundError(`Farmer "${fCode}" not found.`);
    }
    const farmer = await txFarmersRepo.findByIdForUpdate(farmerLookup.id);
    if (!farmer) {
      throw new NotFoundError('Farmer not found.');
    }
    if (requireActive && farmer.status !== 'Active') {
      throw new ConflictError(`Farmer ${farmer.code} is Inactive.`);
    }
    return {
      buyerType: 'farmer',
      customer: null,
      farmer,
      customerCode: farmer.code,
      customerName: farmer.name,
      customerPhone: farmer.phone,
    };
  }
  const code = input.customerCode;
  const customerLookup = await txCustomersRepo.findByCodeOrName(code);
  if (!customerLookup) {
    throw new NotFoundError(`Customer "${code}" not found.`);
  }
  const customer = await txCustomersRepo.findByIdForUpdate(customerLookup.id);
  if (!customer) {
    throw new NotFoundError('Customer not found.');
  }
  if (requireActive && customer.status !== 'Active') {
    throw new ConflictError(`Customer ${customer.code} is Inactive.`);
  }
  return {
    buyerType: 'customer',
    customer,
    farmer: null,
    customerCode: customer.code,
    customerName: customer.name,
    customerPhone: customer.phone,
  };
}

function getLineCode(line: SaveSaleInput['items'][number]): string {
  return (
    line.itemCode.trim() ||
    (line.itemSource === 'aarat' ? line.commodityCode.trim() : line.productCode.trim()) ||
    line.productCode.trim()
  ).toUpperCase();
}

export class SalesService {
  private readonly repo: DrizzleSalesRepository;

  constructor(repo: DrizzleSalesRepository = defaultSalesRepository) {
    this.repo = repo;
  }

  async list(options?: {
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<SaleRecordDto[]> {
    const { headers, itemsBySaleId, paymentsBySaleId } = await this.repo.list(options);
    return headers.map((h) =>
      toSaleDto(h, itemsBySaleId.get(h.id) ?? [], paymentsBySaleId.get(h.id) ?? []),
    );
  }

  async listPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    division?: 'all' | 'store' | 'aarat' | 'mixed' | undefined;
    customer?: string | undefined;
    paymentStatus?: string | undefined;
    status?: string | undefined;
    sortBy?: 'newest' | 'oldest' | 'highest' | 'lowest' | undefined;
  }): Promise<PaginatedResult<SaleRecordDto, SaleListSummary>> {
    const all = await this.list();
    const activeSales = all.filter((s) => s.status !== 'Reversed');
    const totalSales = activeSales.reduce((acc, s) => acc + s.totalAmount, 0);
    const totalReceived = activeSales.reduce((acc, s) => acc + s.receivedAmount, 0);
    const summary: SaleListSummary = {
      totalSales,
      totalReceived,
      outstanding: Math.max(0, totalSales - totalReceived),
      count: all.length,
      customers: Array.from(new Set(all.map((s) => s.customerName))),
    };

    const getPaymentStatus = (s: SaleRecordDto) => {
      const rem = Math.max(0, s.totalAmount - s.receivedAmount);
      if (s.receivedAmount === 0) return 'Unpaid';
      if (rem === 0) return 'Paid';
      return 'Partially Paid';
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const divFilter = options.division ?? 'all';
    const custFilter = options.customer ?? 'all';
    const payFilter = options.paymentStatus ?? 'all';
    const stFilter = options.status ?? 'all';

    let filtered = all.filter((s) => {
      const pStatus = getPaymentStatus(s);
      const div = s.saleDivision || 'store';
      const matchesQ =
        !q ||
        s.id.toLowerCase().includes(q) ||
        s.customerName.toLowerCase().includes(q) ||
        (s.customerPhone || '').includes(q);
      const matchesDiv = divFilter === 'all' || div === divFilter;
      const matchesCust = custFilter === 'all' || s.customerName === custFilter;
      const matchesPay = payFilter === 'all' || pStatus === payFilter;
      const matchesStatus = stFilter === 'all' || s.status === stFilter;
      return matchesQ && matchesDiv && matchesCust && matchesPay && matchesStatus;
    });

    if (options.sortBy === 'oldest') {
      filtered = [...filtered].reverse();
    } else if (options.sortBy === 'highest') {
      filtered = [...filtered].sort((a, b) => b.totalAmount - a.totalAmount);
    } else if (options.sortBy === 'lowest') {
      filtered = [...filtered].sort((a, b) => a.totalAmount - b.totalAmount);
    }

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async getById(idOrNo: string): Promise<SaleRecordDto> {
    const found = await this.repo.findByIdOrNo(idOrNo);
    if (!found) {
      throw new NotFoundError('Sale invoice not found.');
    }
    return toSaleDto(found.header, found.items, found.payments);
  }

  async create(
    input: SaveSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const saleNo = await nextDocumentSequence(tx, 'INV', { padLength: 4 });
      return this.persistAndMaybePost(tx, txSalesRepo, null, saleNo, input, actor);
    });
  }

  async updateDraftOrPost(
    idOrNo: string,
    input: SaveSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const existing = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!existing) {
        throw new NotFoundError('Sale invoice not found.');
      }
      if (existing.status === 'Reversed') {
        throw new ConflictError(`Sale ${existing.saleNo} is Reversed and cannot be edited.`);
      }
      if (existing.status === 'Posted') {
        return this.editPostedSale(tx, txSalesRepo, existing, input, actor);
      }

      return this.persistAndMaybePost(tx, txSalesRepo, existing.id, existing.saleNo, input, actor);
    });
  }

  private async lockCommoditiesByCodes(
    txCommoditiesRepo: DrizzleCommoditiesRepository,
    codes: readonly string[],
  ): Promise<Map<string, StoredCommodity>> {
    const unique = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))].sort();
    const map = new Map<string, StoredCommodity>();
    for (const code of unique) {
      const found = await txCommoditiesRepo.findByCodeForUpdate(code);
      if (found) {
        map.set(found.code.toUpperCase(), found);
      }
    }
    return map;
  }

  private buildComputedLines(
    inputItems: SaveSaleInput['items'],
    productByCode: Map<string, StoredProduct>,
    commodityByCode: Map<string, StoredCommodity>,
    requireActive: boolean,
  ): {
    computedItems: SaveSaleItemData[];
    grossLineTotals: string[];
    lineDiscounts: string[];
    requiredStoreQty: Map<string, DecimalVal>;
    requiredAaratMann: Map<string, DecimalVal>;
    storeNetLinesDec: DecimalVal;
    aaratNetLinesDec: DecimalVal;
    saleDivision: SaleDivision;
  } {
    const computedItems: SaveSaleItemData[] = [];
    const grossLineTotals: string[] = [];
    const lineDiscounts: string[] = [];
    const requiredStoreQty = new Map<string, DecimalVal>();
    const requiredAaratMann = new Map<string, DecimalVal>();
    let storeNetLinesDec = parseDecimal(0);
    let aaratNetLinesDec = parseDecimal(0);
    let hasStore = false;
    let hasAarat = false;

    for (const line of inputItems) {
      const code = getLineCode(line);
      if (line.itemSource === 'aarat') {
        hasAarat = true;
        const commodity = commodityByCode.get(code);
        if (!commodity) {
          throw new NotFoundError(`Commodity "${code}" not found.`);
        }
        if (requireActive && commodity.status !== 'Active') {
          throw new ConflictError(`Commodity "${commodity.code}" is Inactive.`);
        }

        const unit = line.unit === 'kg' ? 'kg' : 'Mann';
        const qtyDec = parseDecimal(line.qty, 'qty');
        const qtyStr = toDbMann(qtyDec);
        const qtyInMannDec =
          unit === 'Mann' ? qtyDec : convertKgToMann(qtyDec, commodity.kgPerMann);
        const qtyInMannStr = toDbMann(qtyInMannDec);
        const rateStr = toDbMoney(line.rate, 'rate');
        const lineDiscountStr = toDbMoney(line.discount, 'lineDiscount');
        const grossLine = mulMoney(qtyStr, rateStr);

        if (compareDecimal(lineDiscountStr, grossLine) > 0) {
          throw new ValidationError(
            `Discount for ${commodity.code} cannot exceed gross line amount.`,
          );
        }

        const grossLineStr = toDbMoney(grossLine);
        const lineTotalStr = toDbMoney(subMoney(grossLineStr, lineDiscountStr));
        grossLineTotals.push(grossLineStr);
        lineDiscounts.push(lineDiscountStr);
        aaratNetLinesDec = addMoney(aaratNetLinesDec, lineTotalStr);
        requiredAaratMann.set(
          commodity.code.toUpperCase(),
          (requiredAaratMann.get(commodity.code.toUpperCase()) ?? parseDecimal(0)).plus(qtyInMannDec),
        );

        computedItems.push({
          itemSource: 'aarat',
          productId: null,
          productCode: commodity.code,
          commodityId: commodity.id,
          commodityCode: commodity.code,
          productName: `${commodity.name} — ${commodity.variety}`,
          category: commodity.category,
          packing: 'Grain / Crop',
          unit,
          qty: qtyStr,
          qtyInMann: qtyInMannStr,
          rate: rateStr,
          discount: lineDiscountStr,
          lineTotal: lineTotalStr,
        });
      } else {
        hasStore = true;
        const product = productByCode.get(code);
        if (!product) {
          throw new NotFoundError(`Product "${code}" not found.`);
        }
        if (requireActive && product.status !== 'Active') {
          throw new ConflictError(`Product "${product.code}" is Inactive.`);
        }

        const qtyStr = toDbQty(line.qty, 'qty');
        const rateStr = toDbMoney(line.rate, 'rate');
        const lineDiscountStr = toDbMoney(line.discount, 'lineDiscount');
        const grossLine = mulMoney(qtyStr, rateStr);

        if (compareDecimal(lineDiscountStr, grossLine) > 0) {
          throw new ValidationError(
            `Discount for ${product.code} cannot exceed gross line amount.`,
          );
        }

        const grossLineStr = toDbMoney(grossLine);
        const lineTotalStr = toDbMoney(subMoney(grossLineStr, lineDiscountStr));
        grossLineTotals.push(grossLineStr);
        lineDiscounts.push(lineDiscountStr);
        storeNetLinesDec = addMoney(storeNetLinesDec, lineTotalStr);
        requiredStoreQty.set(
          product.code.toUpperCase(),
          (requiredStoreQty.get(product.code.toUpperCase()) ?? parseDecimal(0)).plus(
            parseDecimal(qtyStr),
          ),
        );

        computedItems.push({
          itemSource: 'store',
          productId: product.id,
          productCode: product.code,
          commodityId: null,
          commodityCode: null,
          productName: product.name,
          category: product.category,
          packing: product.packing,
          unit: product.unit,
          qty: qtyStr,
          qtyInMann: null,
          rate: rateStr,
          discount: lineDiscountStr,
          lineTotal: lineTotalStr,
        });
      }
    }

    const saleDivision: SaleDivision =
      hasStore && hasAarat ? 'mixed' : hasAarat ? 'aarat' : 'store';

    return {
      computedItems,
      grossLineTotals,
      lineDiscounts,
      requiredStoreQty,
      requiredAaratMann,
      storeNetLinesDec,
      aaratNetLinesDec,
      saleDivision,
    };
  }

  private async editPostedSale(
    tx: DbExecutor,
    txSalesRepo: DrizzleSalesRepository,
    existing: StoredSaleHeader,
    input: SaveSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    if (input.status === 'Draft') {
      throw new ConflictError(
        `Posted sale ${existing.saleNo} cannot be changed back to Draft. Reverse or delete it instead.`,
      );
    }

    const txCustomersRepo = new DrizzleCustomersRepository(tx);
    const txFarmersRepo = new DrizzleFarmersRepository(tx);
    const txProductsRepo = new DrizzleProductsRepository(tx);
    const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

    const {
      buyerType,
      customer: newCustomer,
      farmer: newFarmer,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
    } = await resolveSaleBuyer(txCustomersRepo, txFarmersRepo, input, true);

    const customerChanged = (newCustomer?.id ?? null) !== (existing.customerId ?? null);
    const farmerChanged = (newFarmer?.id ?? null) !== (existing.farmerId ?? null);
    const buyerTypeChanged = buyerType !== existing.buyerType;
    if ((customerChanged || farmerChanged || buyerTypeChanged) && parseDecimal(existing.receivedAmount).gt(0)) {
      throw new ConflictError(
        `Cannot change buyer on ${existing.saleNo} because payments (PKR ${existing.receivedAmount}) are already recorded.`,
      );
    }

    const oldItems = await txSalesRepo.listItemsBySaleId(existing.id);

    const allStoreCodes = [
      ...oldItems.filter((i) => i.itemSource === 'store').map((i) => i.productCode.toUpperCase()),
      ...input.items.filter((i) => i.itemSource !== 'aarat').map(getLineCode),
    ];
    const allCommodityCodes = [
      ...oldItems
        .filter((i) => i.itemSource === 'aarat')
        .map((i) => (i.commodityCode ?? i.productCode).toUpperCase()),
      ...input.items.filter((i) => i.itemSource === 'aarat').map(getLineCode),
    ];

    const lockedProducts =
      allStoreCodes.length > 0 ? await txProductsRepo.findByCodesForUpdate(allStoreCodes) : [];
    const productByCode = new Map<string, StoredProduct>();
    for (const p of lockedProducts) {
      productByCode.set(p.code.toUpperCase(), p);
    }
    const commodityByCode = await this.lockCommoditiesByCodes(txCommoditiesRepo, allCommodityCodes);

    const oldStoreQtyByCode = new Map<string, DecimalVal>();
    const oldAaratMannByCode = new Map<string, DecimalVal>();
    for (const item of oldItems) {
      if (item.itemSource === 'aarat') {
        const cCode = (item.commodityCode ?? item.productCode).toUpperCase();
        const mann = item.qtyInMann ? parseDecimal(item.qtyInMann) : parseDecimal(item.qty);
        oldAaratMannByCode.set(cCode, (oldAaratMannByCode.get(cCode) ?? parseDecimal(0)).plus(mann));
      } else {
        const pCode = item.productCode.toUpperCase();
        oldStoreQtyByCode.set(
          pCode,
          (oldStoreQtyByCode.get(pCode) ?? parseDecimal(0)).plus(parseDecimal(item.qty)),
        );
      }
    }

    const {
      computedItems,
      grossLineTotals,
      lineDiscounts,
      requiredStoreQty: newStoreQtyByCode,
      requiredAaratMann: newAaratMannByCode,
      storeNetLinesDec,
      aaratNetLinesDec,
      saleDivision,
    } = this.buildComputedLines(input.items, productByCode, commodityByCode, true);

    const saleDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const cashGivenNotes =
      buyerType === 'walkin' ? null : input.cashGivenNotes?.trim() || null;
    const {
      subtotalStr,
      discountStr: headerDiscountStr,
      shippingFeeStr,
      goodsTotalStr,
      cashGivenStr,
      totalAmountStr,
    } = computeStoreSaleSummary({
      grossLines: grossLineTotals,
      lineDiscounts,
      clientDiscount: input.discount,
      clientSubtotalHint: input.subtotal,
      shippingFee: input.shippingFee,
      cashGiven: buyerType === 'walkin' ? 0 : input.cashGiven,
    });

    if (parseDecimal(totalAmountStr).lt(parseDecimal(existing.receivedAmount))) {
      throw new ConflictError(
        `Sale total (PKR ${totalAmountStr}) cannot be less than already received amount (PKR ${existing.receivedAmount}).`,
      );
    }

    const { storePortionStr, aaratPortionStr } = computeDivisionPortions(
      saleDivision,
      goodsTotalStr,
      storeNetLinesDec,
      aaratNetLinesDec,
    );

    // Check Store stock sufficiency
    const allUniqueStoreCodes = [
      ...new Set([...oldStoreQtyByCode.keys(), ...newStoreQtyByCode.keys()]),
    ];
    for (const code of allUniqueStoreCodes) {
      const prod = productByCode.get(code);
      if (!prod) continue;
      const oldQty = oldStoreQtyByCode.get(code) ?? parseDecimal(0);
      const newQty = newStoreQtyByCode.get(code) ?? parseDecimal(0);
      const availableAfter = parseDecimal(prod.availableQty).plus(oldQty).minus(newQty);
      if (availableAfter.lt(0)) {
        throw new ConflictError(
          `Insufficient stock for ${code}. Available including existing invoice: ${toDbQty(parseDecimal(prod.availableQty).plus(oldQty))}, required: ${toDbQty(newQty)}.`,
        );
      }
    }

    // Check Aarat commodity stock sufficiency
    const allUniqueCmdCodes = [
      ...new Set([...oldAaratMannByCode.keys(), ...newAaratMannByCode.keys()]),
    ];
    for (const code of allUniqueCmdCodes) {
      const cmd = commodityByCode.get(code);
      if (!cmd) continue;
      const oldMann = oldAaratMannByCode.get(code) ?? parseDecimal(0);
      const newMann = newAaratMannByCode.get(code) ?? parseDecimal(0);
      const availAfter = parseDecimal(cmd.availMann).plus(oldMann).minus(newMann);
      if (availAfter.lt(0)) {
        throw new ConflictError(
          `Insufficient commodity stock for ${code}. Available including this sale: ${toDbMann(parseDecimal(cmd.availMann).plus(oldMann))} Mann, requested: ${toDbMann(newMann)} Mann.`,
        );
      }
    }

    const oldCustomer =
      existing.customerId && (customerChanged || buyerTypeChanged)
        ? await txCustomersRepo.findByIdForUpdate(existing.customerId)
        : existing.customerId === newCustomer?.id
          ? newCustomer
          : null;
    if (existing.customerId && !oldCustomer) {
      throw new NotFoundError('Original customer not found.');
    }

    const oldFarmer =
      existing.farmerId && (farmerChanged || buyerTypeChanged)
        ? await txFarmersRepo.findByIdForUpdate(existing.farmerId)
        : existing.farmerId === newFarmer?.id
          ? newFarmer
          : null;
    if (existing.farmerId && !oldFarmer) {
      throw new NotFoundError('Original farmer not found.');
    }

    // Reconcile Store stock quantities
    for (const code of allUniqueStoreCodes) {
      const prod = productByCode.get(code);
      if (!prod) continue;
      const oldQty = oldStoreQtyByCode.get(code) ?? parseDecimal(0);
      const newQty = newStoreQtyByCode.get(code) ?? parseDecimal(0);
      const finalQtyStr = toDbQty(parseDecimal(prod.availableQty).plus(oldQty).minus(newQty));
      await txProductsRepo.updateStockAndPurchasePrice(prod.id, finalQtyStr, prod.purchasePrice);

      const stockDelta = oldQty.minus(newQty);
      if (!stockDelta.isZero()) {
        const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
        await txProductsRepo.createMovement({
          movementNo,
          productId: prod.id,
          productCode: prod.code,
          movementDate: saleDate,
          referenceNo: existing.saleNo,
          type: 'Adjustment',
          partyOrDescription: `Sale edited — ${partyName}`,
          qtyIn: stockDelta.gt(0) ? toDbQty(stockDelta) : '0.000',
          qtyOut: stockDelta.lt(0) ? toDbQty(stockDelta.abs()) : '0.000',
          balanceAfter: finalQtyStr,
          createdByUserId: actor.userId,
        });
      }
    }

    // Reconcile Aarat commodity stock quantities
    for (const code of allUniqueCmdCodes) {
      const cmd = commodityByCode.get(code);
      if (!cmd) continue;
      const oldMann = oldAaratMannByCode.get(code) ?? parseDecimal(0);
      const newMann = newAaratMannByCode.get(code) ?? parseDecimal(0);
      const finalMannStr = toDbMann(parseDecimal(cmd.availMann).plus(oldMann).minus(newMann));
      await txCommoditiesRepo.updateStockAndAvgRate(cmd.id, finalMannStr, cmd.avgRatePerMann);

      const mannDelta = oldMann.minus(newMann);
      if (!mannDelta.isZero()) {
        const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
        await txCommoditiesRepo.createMovement({
          movementNo: movNo,
          commodityId: cmd.id,
          commodityCode: cmd.code,
          movementDate: saleDate,
          referenceNo: existing.saleNo,
          type: 'Adjustment',
          partyOrDescription: `Sale edited — ${partyName}`,
          qtyChangeMann: toDbMann(mannDelta),
          balanceAfterMann: finalMannStr,
          createdByUserId: actor.userId,
        });
      }
    }

    const saved = await txSalesRepo.replaceDraftHeaderAndItems(
      existing.id,
      {
        saleDate,
        buyerType,
        isWalkIn: buyerType === 'walkin',
        customerId: newCustomer?.id ?? null,
        farmerId: newFarmer?.id ?? null,
        customerCode: partyCode,
        customerName: partyName,
        customerPhone: partyPhone,
        saleDivision,
        storePortion: storePortionStr,
        aaratPortion: aaratPortionStr,
        itemsCount: computedItems.length,
        subtotal: subtotalStr,
        discount: headerDiscountStr,
        shippingFee: shippingFeeStr,
        cashGiven: cashGivenStr,
        cashGivenNotes,
        totalAmount: totalAmountStr,
        advanceApplied: existing.advanceApplied,
        receivedAmount: existing.receivedAmount,
        status: 'Posted',
        dispatchRef: input.dispatchRef ?? null,
        notes: input.notes ?? null,
        postedAt: existing.postedAt ?? new Date(),
      },
      computedItems,
    );

    const txTime = new Date(`${saleDate}T12:00:00Z`);
    const itemSummaryText = computedItems
      .slice(0, 3)
      .map((i) => `${Number(i.qty)} ${i.unit} ${i.productName}`)
      .join(', ');
    const itemSummaryFull = `${itemSummaryText}${computedItems.length > 3 ? ` +${computedItems.length - 3} more` : ''}`;

    const oldStoreObligationStr = toDbMoney(addMoney(existing.storePortion, existing.cashGiven));
    const newStoreObligationStr = toDbMoney(addMoney(storePortionStr, cashGivenStr));

    if (customerChanged || farmerChanged || buyerTypeChanged) {
      if (oldCustomer) {
        if (compareDecimal(oldStoreObligationStr, 0) > 0) {
          const nextOldStore = toDbMoney(subMoney(oldCustomer.storeBalance, oldStoreObligationStr));
          await txCustomersRepo.createStoreKhataEntry({
            customerId: oldCustomer.id,
            entryDate: saleDate,
            referenceNo: existing.saleNo,
            entryType: 'Reversal',
            description: `Sale ${existing.saleNo} reassigned to ${partyName}`,
            debit: '0.00',
            credit: oldStoreObligationStr,
            runningBalance: nextOldStore,
            method: null,
            recordedByName: actor.userName,
          });
          await txCustomersRepo.updateStoreBalance(oldCustomer.id, nextOldStore, txTime);
        }
        if (compareDecimal(existing.aaratPortion, 0) > 0) {
          const nextOldAarat = toDbMoney(subMoney(oldCustomer.aaratBalance, existing.aaratPortion));
          await txCustomersRepo.createAaratKhataEntry({
            customerId: oldCustomer.id,
            entryDate: saleDate,
            referenceNo: existing.saleNo,
            entryType: 'Reversal',
            description: `Sale ${existing.saleNo} reassigned to ${partyName}`,
            debit: '0.00',
            credit: existing.aaratPortion,
            runningBalance: nextOldAarat,
            method: null,
            recordedByName: actor.userName,
          });
          await txCustomersRepo.updateAaratBalance(oldCustomer.id, nextOldAarat, txTime);
        }
      }

      if (oldFarmer) {
        await txFarmersRepo.createKhataEntry({
          farmerId: oldFarmer.id,
          entryDate: saleDate,
          referenceNo: existing.saleNo,
          entryType: 'Reversal',
          description: `Sale ${existing.saleNo} reassigned to ${partyName}`,
          deductions: '0.00',
          debit: '0.00',
          credit: existing.totalAmount,
          runningBalance: '0.00',
          method: null,
          recordedByName: actor.userName,
        });
        const nextOldFrmBal = await txFarmersRepo.resequenceKhataBalances(oldFarmer.id);
        await txFarmersRepo.updatePayableAndLastPurchase(oldFarmer.id, nextOldFrmBal, txTime);
      }

      if (newCustomer) {
        if (compareDecimal(newStoreObligationStr, 0) > 0) {
          let runningNewStore = newCustomer.storeBalance;
          if (compareDecimal(storePortionStr, 0) > 0) {
            runningNewStore = toDbMoney(addMoney(runningNewStore, storePortionStr));
            await txCustomersRepo.createStoreKhataEntry({
              customerId: newCustomer.id,
              entryDate: saleDate,
              referenceNo: existing.saleNo,
              entryType: 'Sale',
              description: `Sale ${existing.saleNo} (Store items)`,
              debit: storePortionStr,
              credit: '0.00',
              runningBalance: runningNewStore,
              method: null,
              recordedByName: actor.userName,
            });
          }
          if (compareDecimal(cashGivenStr, 0) > 0) {
            runningNewStore = toDbMoney(addMoney(runningNewStore, cashGivenStr));
            await txCustomersRepo.createStoreKhataEntry({
              customerId: newCustomer.id,
              entryDate: saleDate,
              referenceNo: existing.saleNo,
              entryType: 'Cash Given',
              description: cashGivenNotes
                ? `Cash issued (${existing.saleNo}): ${cashGivenNotes}`
                : `Cash issued with sale ${existing.saleNo}`,
              debit: cashGivenStr,
              credit: '0.00',
              runningBalance: runningNewStore,
              method: null,
              recordedByName: actor.userName,
            });
          }
          await txCustomersRepo.updateStoreBalance(newCustomer.id, runningNewStore, txTime);
        }
        if (compareDecimal(aaratPortionStr, 0) > 0) {
          const nextNewAarat = toDbMoney(addMoney(newCustomer.aaratBalance, aaratPortionStr));
          await txCustomersRepo.createAaratKhataEntry({
            customerId: newCustomer.id,
            entryDate: saleDate,
            referenceNo: existing.saleNo,
            entryType: 'Sale',
            description: `Sale ${existing.saleNo} (Aarat crops)`,
            debit: aaratPortionStr,
            credit: '0.00',
            runningBalance: nextNewAarat,
            method: null,
            recordedByName: actor.userName,
          });
          await txCustomersRepo.updateAaratBalance(newCustomer.id, nextNewAarat, txTime);
        }
      }

      if (newFarmer) {
        if (compareDecimal(goodsTotalStr, 0) > 0) {
          await txFarmersRepo.createKhataEntry({
            farmerId: newFarmer.id,
            entryDate: saleDate,
            referenceNo: existing.saleNo,
            entryType: 'Items Advance',
            description: `Sale invoice ${existing.saleNo}: ${itemSummaryFull}`,
            deductions: '0.00',
            debit: goodsTotalStr,
            credit: '0.00',
            runningBalance: '0.00',
            method: null,
            recordedByName: actor.userName,
          });
        }
        if (compareDecimal(cashGivenStr, 0) > 0) {
          await txFarmersRepo.createKhataEntry({
            farmerId: newFarmer.id,
            entryDate: saleDate,
            referenceNo: existing.saleNo,
            entryType: 'Cash Advance',
            description: cashGivenNotes
              ? `Cash issued (${existing.saleNo}): ${cashGivenNotes}`
              : `Cash issued with sale ${existing.saleNo}`,
            deductions: '0.00',
            debit: cashGivenStr,
            credit: '0.00',
            runningBalance: '0.00',
            method: null,
            recordedByName: actor.userName,
          });
        }
        const nextNewFrmBal = await txFarmersRepo.resequenceKhataBalances(newFarmer.id);
        await txFarmersRepo.updatePayableAndLastPurchase(newFarmer.id, nextNewFrmBal, txTime);
      }
    } else if (oldCustomer) {
      const deltaStore = parseDecimal(newStoreObligationStr).minus(parseDecimal(oldStoreObligationStr));
      if (!deltaStore.isZero()) {
        const nextStoreBal = toDbMoney(addMoney(oldCustomer.storeBalance, deltaStore));
        await txCustomersRepo.createStoreKhataEntry({
          customerId: oldCustomer.id,
          entryDate: saleDate,
          referenceNo: existing.saleNo,
          entryType: 'Adjustment',
          description: `Edited sale ${existing.saleNo} Store/Cash total (${oldStoreObligationStr} -> ${newStoreObligationStr})`,
          debit: deltaStore.gt(0) ? toDbMoney(deltaStore) : '0.00',
          credit: deltaStore.lt(0) ? toDbMoney(deltaStore.abs()) : '0.00',
          runningBalance: nextStoreBal,
          method: null,
          recordedByName: actor.userName,
        });
        await txCustomersRepo.updateStoreBalance(oldCustomer.id, nextStoreBal, txTime);
      }

      const deltaAarat = parseDecimal(aaratPortionStr).minus(parseDecimal(existing.aaratPortion));
      if (!deltaAarat.isZero()) {
        const nextAaratBal = toDbMoney(addMoney(oldCustomer.aaratBalance, deltaAarat));
        await txCustomersRepo.createAaratKhataEntry({
          customerId: oldCustomer.id,
          entryDate: saleDate,
          referenceNo: existing.saleNo,
          entryType: 'Adjustment',
          description: `Edited sale ${existing.saleNo} Aarat portion (${existing.aaratPortion} -> ${aaratPortionStr})`,
          debit: deltaAarat.gt(0) ? toDbMoney(deltaAarat) : '0.00',
          credit: deltaAarat.lt(0) ? toDbMoney(deltaAarat.abs()) : '0.00',
          runningBalance: nextAaratBal,
          method: null,
          recordedByName: actor.userName,
        });
        await txCustomersRepo.updateAaratBalance(oldCustomer.id, nextAaratBal, txTime);
      }
    } else if (oldFarmer) {
      const deltaTotal = parseDecimal(totalAmountStr).minus(parseDecimal(existing.totalAmount));
      if (!deltaTotal.isZero()) {
        await txFarmersRepo.createKhataEntry({
          farmerId: oldFarmer.id,
          entryDate: saleDate,
          referenceNo: existing.saleNo,
          entryType: 'Adjustment',
          description: `Edited sale ${existing.saleNo} (${existing.totalAmount} -> ${totalAmountStr})`,
          deductions: '0.00',
          debit: deltaTotal.gt(0) ? toDbMoney(deltaTotal) : '0.00',
          credit: deltaTotal.lt(0) ? toDbMoney(deltaTotal.abs()) : '0.00',
          runningBalance: '0.00',
          method: null,
          recordedByName: actor.userName,
        });
        const nextFrmBal = await txFarmersRepo.resequenceKhataBalances(oldFarmer.id);
        await txFarmersRepo.updatePayableAndLastPurchase(oldFarmer.id, nextFrmBal, txTime);
      }
    }

    const payments = await txSalesRepo.listPaymentsBySaleId(saved.header.id);
    return toSaleDto(saved.header, saved.items, payments);
  }

  private async persistAndMaybePost(
    tx: DbExecutor,
    txSalesRepo: DrizzleSalesRepository,
    existingSaleId: string | null,
    saleNo: string,
    input: SaveSaleInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    const txCustomersRepo = new DrizzleCustomersRepository(tx);
    const txFarmersRepo = new DrizzleFarmersRepository(tx);
    const txProductsRepo = new DrizzleProductsRepository(tx);
    const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

    const {
      buyerType,
      customer,
      farmer,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
    } = await resolveSaleBuyer(txCustomersRepo, txFarmersRepo, input, input.status === 'Posted');

    const storeCodes = input.items
      .filter((i) => i.itemSource !== 'aarat')
      .map(getLineCode);
    const cmdCodes = input.items
      .filter((i) => i.itemSource === 'aarat')
      .map(getLineCode);

    const lockedProducts =
      storeCodes.length > 0 ? await txProductsRepo.findByCodesForUpdate(storeCodes) : [];
    const productByCode = new Map<string, StoredProduct>();
    for (const p of lockedProducts) {
      productByCode.set(p.code.toUpperCase(), p);
    }
    const commodityByCode = await this.lockCommoditiesByCodes(txCommoditiesRepo, cmdCodes);

    const {
      computedItems,
      grossLineTotals,
      lineDiscounts,
      requiredStoreQty,
      requiredAaratMann,
      storeNetLinesDec,
      aaratNetLinesDec,
      saleDivision,
    } = this.buildComputedLines(
      input.items,
      productByCode,
      commodityByCode,
      input.status === 'Posted',
    );

    const saleDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const cashGivenNotes =
      buyerType === 'walkin' ? null : input.cashGivenNotes?.trim() || null;
    const {
      subtotalStr,
      discountStr: headerDiscountStr,
      shippingFeeStr,
      goodsTotalStr,
      cashGivenStr,
      totalAmountStr,
    } = computeStoreSaleSummary({
      grossLines: grossLineTotals,
      lineDiscounts,
      clientDiscount: input.discount,
      clientSubtotalHint: input.subtotal,
      shippingFee: input.shippingFee,
      cashGiven: buyerType === 'walkin' ? 0 : input.cashGiven,
    });

    const { storePortionStr, aaratPortionStr } = computeDivisionPortions(
      saleDivision,
      goodsTotalStr,
      storeNetLinesDec,
      aaratNetLinesDec,
    );

    if (input.status === 'Draft') {
      const draftData = {
        saleDate,
        buyerType,
        isWalkIn: buyerType === 'walkin',
        customerId: customer?.id ?? null,
        farmerId: farmer?.id ?? null,
        customerCode: partyCode,
        customerName: partyName,
        customerPhone: partyPhone,
        saleDivision,
        storePortion: storePortionStr,
        aaratPortion: aaratPortionStr,
        itemsCount: computedItems.length,
        subtotal: subtotalStr,
        discount: headerDiscountStr,
        shippingFee: shippingFeeStr,
        cashGiven: cashGivenStr,
        cashGivenNotes,
        totalAmount: totalAmountStr,
        advanceApplied: '0.00',
        receivedAmount: '0.00',
        status: 'Draft' as const,
        dispatchRef: input.dispatchRef ?? null,
        notes: input.notes ?? null,
        postedAt: null,
      };

      const saved =
        existingSaleId === null
          ? await txSalesRepo.createHeaderAndItems(
              { ...draftData, saleNo, createdByUserId: actor.userId },
              computedItems,
            )
          : await txSalesRepo.replaceDraftHeaderAndItems(existingSaleId, draftData, computedItems);

      return toSaleDto(saved.header, saved.items, []);
    }

    // Status === 'Posted': validate Store + Aarat stock before mutating
    for (const [code, requiredQty] of requiredStoreQty.entries()) {
      const prod = productByCode.get(code);
      if (!prod || parseDecimal(prod.availableQty).lt(requiredQty)) {
        throw new ConflictError(
          `Insufficient store stock for ${code}. Available: ${prod?.availableQty ?? '0.000'}, required: ${toDbQty(requiredQty)}.`,
        );
      }
    }

    for (const [code, requiredMann] of requiredAaratMann.entries()) {
      const cmd = commodityByCode.get(code);
      if (!cmd || parseDecimal(cmd.availMann).lt(requiredMann)) {
        throw new ConflictError(
          `Insufficient commodity stock for ${code}. Available: ${cmd?.availMann ?? '0.0000'} Mann, requested: ${toDbMann(requiredMann)} Mann.`,
        );
      }
    }

    const storePortionDec = parseDecimal(storePortionStr);
    const cashGivenDec = parseDecimal(cashGivenStr);
    const storeObligationDec = addMoney(storePortionDec, cashGivenDec);
    const aaratPortionDec = parseDecimal(aaratPortionStr);

    const advanceAppliedStr = toDbMoney(input.advanceApplied, 'advanceApplied');
    if (buyerType !== 'customer' && parseDecimal(advanceAppliedStr).gt(0)) {
      throw new ValidationError('Customer advance credit can only be applied on Customer sales.');
    }

    const availStoreAdv =
      customer && storeObligationDec.gt(0) && parseDecimal(customer.storeBalance).lt(0)
        ? minDec(storeObligationDec, parseDecimal(customer.storeBalance).abs())
        : parseDecimal(0);
    const availAaratAdv =
      customer && aaratPortionDec.gt(0) && parseDecimal(customer.aaratBalance).lt(0)
        ? minDec(aaratPortionDec, parseDecimal(customer.aaratBalance).abs())
        : parseDecimal(0);
    const totalAvailAdv = addMoney(availStoreAdv, availAaratAdv);

    if (parseDecimal(advanceAppliedStr).gt(totalAvailAdv)) {
      throw new ConflictError(
        `Applied advance credit (PKR ${advanceAppliedStr}) exceeds available customer advance credit (PKR ${toDbMoney(totalAvailAdv)}).`,
      );
    }

    const cashNowStr = toDbMoney(input.receivedAmount, 'receivedAmount');
    const totalSettledStr = toDbMoney(addMoney(advanceAppliedStr, cashNowStr));
    if (compareDecimal(totalSettledStr, totalAmountStr) > 0) {
      throw new ValidationError(
        `Applied advance + cash received (PKR ${totalSettledStr}) cannot exceed invoice total (PKR ${totalAmountStr}).`,
      );
    }

    const postedData = {
      saleDate,
      buyerType,
      isWalkIn: buyerType === 'walkin',
      customerId: customer?.id ?? null,
      farmerId: farmer?.id ?? null,
      customerCode: partyCode,
      customerName: partyName,
      customerPhone: partyPhone,
      saleDivision,
      storePortion: storePortionStr,
      aaratPortion: aaratPortionStr,
      itemsCount: computedItems.length,
      subtotal: subtotalStr,
      discount: headerDiscountStr,
      shippingFee: shippingFeeStr,
      cashGiven: cashGivenStr,
      cashGivenNotes,
      totalAmount: totalAmountStr,
      advanceApplied: advanceAppliedStr,
      receivedAmount: totalSettledStr,
      status: 'Posted' as const,
      dispatchRef: input.dispatchRef ?? null,
      notes: input.notes ?? null,
      postedAt: new Date(),
    };

    const saved =
      existingSaleId === null
        ? await txSalesRepo.createHeaderAndItems(
            { ...postedData, saleNo, createdByUserId: actor.userId },
            computedItems,
          )
        : await txSalesRepo.replaceDraftHeaderAndItems(existingSaleId, postedData, computedItems);

    // Deduct Store & Aarat inventory + log movements
    for (const item of computedItems) {
      if (item.itemSource === 'aarat') {
        const cmdCode = (item.commodityCode ?? item.productCode).toUpperCase();
        const currentCmd = commodityByCode.get(cmdCode);
        if (!currentCmd) continue;
        const mannOut = parseDecimal(item.qtyInMann ?? item.qty);
        const nextMannStr = toDbMann(parseDecimal(currentCmd.availMann).minus(mannOut));
        const updatedCmd = await txCommoditiesRepo.updateStockAndAvgRate(
          currentCmd.id,
          nextMannStr,
          currentCmd.avgRatePerMann,
        );
        commodityByCode.set(cmdCode, updatedCmd);

        const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
        await txCommoditiesRepo.createMovement({
          movementNo: movNo,
          commodityId: currentCmd.id,
          commodityCode: currentCmd.code,
          movementDate: saleDate,
          referenceNo: saleNo,
          type: 'Aarat Sale',
          partyOrDescription: `${partyName} (${item.qty} ${item.unit})`,
          qtyChangeMann: toDbMann(mannOut.neg()),
          balanceAfterMann: nextMannStr,
          createdByUserId: actor.userId,
        });
      } else {
        const currentProduct = productByCode.get(item.productCode.toUpperCase());
        if (!currentProduct) continue;

        const nextQtyStr = toDbQty(
          parseDecimal(currentProduct.availableQty).minus(parseDecimal(item.qty)),
        );
        const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
          currentProduct.id,
          nextQtyStr,
          currentProduct.purchasePrice,
        );
        productByCode.set(updatedProd.code.toUpperCase(), updatedProd);

        const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
        await txProductsRepo.createMovement({
          movementNo,
          productId: currentProduct.id,
          productCode: currentProduct.code,
          movementDate: saleDate,
          referenceNo: saleNo,
          type: 'Sale',
          partyOrDescription: partyName,
          qtyIn: '0.000',
          qtyOut: toDbQty(item.qty),
          balanceAfter: nextQtyStr,
          createdByUserId: actor.userId,
        });
      }
    }

    if (customer) {
      const { storeShareStr: storeAdvUsed, aaratShareStr: aaratAdvUsed } =
        allocateAcrossDivisions(
          parseDecimal(advanceAppliedStr),
          availStoreAdv,
          availAaratAdv,
          storeObligationDec,
          aaratPortionDec,
        );

      const storeRoomAfterAdv = subMoney(storeObligationDec, storeAdvUsed);
      const aaratRoomAfterAdv = subMoney(aaratPortionDec, aaratAdvUsed);

      const { storeShareStr: storeCashNow, aaratShareStr: aaratCashNow } =
        allocateAcrossDivisions(
          parseDecimal(cashNowStr),
          storeRoomAfterAdv,
          aaratRoomAfterAdv,
          storeRoomAfterAdv,
          aaratRoomAfterAdv,
        );

      const txDateObj = new Date(`${saleDate}T12:00:00Z`);

      if (storeObligationDec.gt(0)) {
        let runningStoreBal = customer.storeBalance;
        if (storePortionDec.gt(0)) {
          runningStoreBal = toDbMoney(addMoney(runningStoreBal, storePortionStr));
          await txCustomersRepo.createStoreKhataEntry({
            customerId: customer.id,
            entryDate: saleDate,
            referenceNo: saleNo,
            entryType: 'Sale',
            description:
              saleDivision === 'mixed'
                ? `Unified sale ${saleNo} (Store portion)`
                : `Store sale ${saleNo} (${String(computedItems.length)} items)`,
            debit: storePortionStr,
            credit: '0.00',
            runningBalance: runningStoreBal,
            method: null,
            recordedByName: actor.userName,
          });
        }

        if (cashGivenDec.gt(0)) {
          runningStoreBal = toDbMoney(addMoney(runningStoreBal, cashGivenStr));
          await txCustomersRepo.createStoreKhataEntry({
            customerId: customer.id,
            entryDate: saleDate,
            referenceNo: saleNo,
            entryType: 'Cash Given',
            description: cashGivenNotes
              ? `Cash issued (${saleNo}): ${cashGivenNotes}`
              : `Cash issued with sale ${saleNo}`,
            debit: cashGivenStr,
            credit: '0.00',
            runningBalance: runningStoreBal,
            method: null,
            recordedByName: actor.userName,
          });
        }

        if (compareDecimal(storeCashNow, 0) > 0) {
          const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
          const ref = input.paymentReference || paymentNo;
          runningStoreBal = toDbMoney(subMoney(runningStoreBal, storeCashNow));

          await txCustomersRepo.createStorePayment({
            paymentNo,
            customerId: customer.id,
            saleId: saved.header.id,
            paymentDate: saleDate,
            amount: storeCashNow,
            method: input.paymentMethod,
            reference: ref,
            notes: `Initial receipt for ${saleNo}`,
            recordedByUserId: actor.userId,
            recordedByName: actor.userName,
          });

          await txCustomersRepo.createStoreKhataEntry({
            customerId: customer.id,
            entryDate: saleDate,
            referenceNo: ref,
            entryType: 'Payment',
            description: `Payment received for ${saleNo} via ${input.paymentMethod}`,
            debit: '0.00',
            credit: storeCashNow,
            runningBalance: runningStoreBal,
            method: input.paymentMethod,
            recordedByName: actor.userName,
          });
        }
        await txCustomersRepo.updateStoreBalance(customer.id, runningStoreBal, txDateObj);
      }

      if (aaratPortionDec.gt(0)) {
        const balAfterInv = toDbMoney(addMoney(customer.aaratBalance, aaratPortionStr));
        await txCustomersRepo.createAaratKhataEntry({
          customerId: customer.id,
          entryDate: saleDate,
          referenceNo: saleNo,
          entryType: 'Sale',
          description:
            saleDivision === 'mixed'
              ? `Unified sale ${saleNo} (Aarat crop portion)`
              : `Aarat crop sale ${saleNo} (${computedItems.filter((i) => i.itemSource === 'aarat').map((i) => i.productName).join(', ')})`,
          debit: aaratPortionStr,
          credit: '0.00',
          runningBalance: balAfterInv,
          method: null,
          recordedByName: actor.userName,
        });

        let finalAaratBal = balAfterInv;
        if (compareDecimal(aaratCashNow, 0) > 0) {
          const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
          const ref = input.paymentReference || paymentNo;
          finalAaratBal = toDbMoney(subMoney(balAfterInv, aaratCashNow));

          await txCustomersRepo.createStorePayment({
            paymentNo,
            customerId: customer.id,
            saleId: saved.header.id,
            paymentDate: saleDate,
            amount: aaratCashNow,
            method: input.paymentMethod,
            reference: ref,
            notes: `Initial Aarat receipt for ${saleNo}`,
            recordedByUserId: actor.userId,
            recordedByName: actor.userName,
          });

          await txCustomersRepo.createAaratKhataEntry({
            customerId: customer.id,
            entryDate: saleDate,
            referenceNo: ref,
            entryType: 'Payment',
            description: `Aarat receipt for ${saleNo} via ${input.paymentMethod}`,
            debit: '0.00',
            credit: aaratCashNow,
            runningBalance: finalAaratBal,
            method: input.paymentMethod,
            recordedByName: actor.userName,
          });
        }
        await txCustomersRepo.updateAaratBalance(customer.id, finalAaratBal, txDateObj);
      }
    } else if (farmer) {
      const txDateObj = new Date(`${saleDate}T12:00:00Z`);
      const itemSummaryText = computedItems
        .slice(0, 3)
        .map((i) => `${Number(i.qty)} ${i.unit} ${i.productName}`)
        .join(', ');
      const itemSummaryFull = `${itemSummaryText}${computedItems.length > 3 ? ` +${computedItems.length - 3} more` : ''}`;

      if (compareDecimal(goodsTotalStr, 0) > 0) {
        await txFarmersRepo.createKhataEntry({
          farmerId: farmer.id,
          entryDate: saleDate,
          referenceNo: saleNo,
          entryType: 'Items Advance',
          description: `Sale invoice ${saleNo}: ${itemSummaryFull}`,
          deductions: '0.00',
          debit: goodsTotalStr,
          credit: '0.00',
          runningBalance: '0.00',
          method: null,
          recordedByName: actor.userName,
        });
      }

      if (cashGivenDec.gt(0)) {
        await txFarmersRepo.createKhataEntry({
          farmerId: farmer.id,
          entryDate: saleDate,
          referenceNo: saleNo,
          entryType: 'Cash Advance',
          description: cashGivenNotes
            ? `Cash issued (${saleNo}): ${cashGivenNotes}`
            : `Cash issued with sale ${saleNo}`,
          deductions: '0.00',
          debit: cashGivenStr,
          credit: '0.00',
          runningBalance: '0.00',
          method: null,
          recordedByName: actor.userName,
        });
      }

      if (compareDecimal(cashNowStr, 0) > 0) {
        const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
        const ref = input.paymentReference || paymentNo;

        await txCustomersRepo.createStorePayment({
          paymentNo,
          customerId: null,
          saleId: saved.header.id,
          paymentDate: saleDate,
          amount: cashNowStr,
          method: input.paymentMethod,
          reference: ref,
          notes: `Farmer sale counter payment (${farmer.code}) for ${saleNo}`,
          recordedByUserId: actor.userId,
          recordedByName: actor.userName,
        });

        await txFarmersRepo.createKhataEntry({
          farmerId: farmer.id,
          entryDate: saleDate,
          referenceNo: ref,
          entryType: 'Payment',
          description: `Cash received against ${saleNo} via ${input.paymentMethod}`,
          deductions: '0.00',
          debit: '0.00',
          credit: cashNowStr,
          runningBalance: '0.00',
          method: input.paymentMethod,
          recordedByName: actor.userName,
        });
      }

      const finalFarmerBal = await txFarmersRepo.resequenceKhataBalances(farmer.id);
      await txFarmersRepo.updatePayableAndLastPurchase(farmer.id, finalFarmerBal, txDateObj);
    } else if (compareDecimal(cashNowStr, 0) > 0) {
      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.paymentReference || paymentNo;
      await txCustomersRepo.createStorePayment({
        paymentNo,
        customerId: null,
        saleId: saved.header.id,
        paymentDate: saleDate,
        amount: cashNowStr,
        method: input.paymentMethod,
        reference: ref,
        notes: `Walk-in receipt for ${saleNo}`,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });
    }

    const payments = await txSalesRepo.listPaymentsBySaleId(saved.header.id);
    return toSaleDto(saved.header, saved.items, payments);
  }

  async receivePayment(
    idOrNo: string,
    input: SalePaymentInput,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    const amountStr = toDbMoney(input.amount, 'amount');

    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const header = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Sale invoice not found.');
      }
      if (header.status !== 'Posted') {
        throw new ConflictError(
          `Payments can only be received for Posted invoices (current: ${header.status}).`,
        );
      }

      const remaining = subMoney(header.totalAmount, header.receivedAmount);
      if (compareDecimal(amountStr, remaining) > 0) {
        throw new ConflictError(
          `Payment of PKR ${amountStr} exceeds remaining invoice balance of PKR ${toDbMoney(remaining)}.`,
        );
      }

      const txCustomersRepo = new DrizzleCustomersRepository(tx);
      const txFarmersRepo = new DrizzleFarmersRepository(tx);
      const customer = header.customerId
        ? await txCustomersRepo.findByIdForUpdate(header.customerId)
        : null;
      if (header.customerId && !customer) {
        throw new NotFoundError('Customer not found.');
      }
      const farmer = header.farmerId
        ? await txFarmersRepo.findByIdForUpdate(header.farmerId)
        : null;
      if (header.farmerId && !farmer) {
        throw new NotFoundError('Farmer not found.');
      }

      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.reference || paymentNo;

      await txCustomersRepo.createStorePayment({
        paymentNo,
        customerId: customer?.id ?? null,
        saleId: header.id,
        paymentDate: input.date,
        amount: amountStr,
        method: input.method,
        reference: ref,
        notes: input.notes ?? (farmer ? `Farmer sale payment (${farmer.code})` : null),
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      const nextReceived = toDbMoney(addMoney(header.receivedAmount, amountStr));
      const updatedHeader = await txSalesRepo.updateReceivedAmount(header.id, nextReceived);

      if (farmer) {
        await txFarmersRepo.createKhataEntry({
          farmerId: farmer.id,
          entryDate: input.date,
          referenceNo: ref,
          entryType: 'Payment',
          description: `Payment received from farmer for ${header.saleNo} via ${input.method}`,
          deductions: '0.00',
          debit: '0.00',
          credit: amountStr,
          runningBalance: '0.00',
          method: input.method,
          recordedByName: actor.userName,
        });
        const nextFrmBal = await txFarmersRepo.resequenceKhataBalances(farmer.id);
        await txFarmersRepo.updatePayableAndLastPurchase(
          farmer.id,
          nextFrmBal,
          new Date(`${input.date}T12:00:00Z`),
        );
      } else if (customer) {
        const txDateObj = new Date(`${input.date}T12:00:00Z`);
        const storeObligation = addMoney(header.storePortion, header.cashGiven);
        const { storeShareStr, aaratShareStr } = allocateAcrossDivisions(
          parseDecimal(amountStr),
          storeObligation,
          parseDecimal(header.aaratPortion),
          storeObligation,
          parseDecimal(header.aaratPortion),
        );

        if (compareDecimal(storeShareStr, 0) > 0) {
          const nextStoreBal = toDbMoney(subMoney(customer.storeBalance, storeShareStr));
          await txCustomersRepo.createStoreKhataEntry({
            customerId: customer.id,
            entryDate: input.date,
            referenceNo: ref,
            entryType: 'Payment',
            description: `Payment received for ${header.saleNo} via ${input.method}`,
            debit: '0.00',
            credit: storeShareStr,
            runningBalance: nextStoreBal,
            method: input.method,
            recordedByName: actor.userName,
          });
          await txCustomersRepo.updateStoreBalance(customer.id, nextStoreBal, txDateObj);
        }

        if (compareDecimal(aaratShareStr, 0) > 0) {
          const nextAaratBal = toDbMoney(subMoney(customer.aaratBalance, aaratShareStr));
          await txCustomersRepo.createAaratKhataEntry({
            customerId: customer.id,
            entryDate: input.date,
            referenceNo: ref,
            entryType: 'Payment',
            description: `Aarat receipt for ${header.saleNo} via ${input.method}`,
            debit: '0.00',
            credit: aaratShareStr,
            runningBalance: nextAaratBal,
            method: input.method,
            recordedByName: actor.userName,
          });
          await txCustomersRepo.updateAaratBalance(customer.id, nextAaratBal, txDateObj);
        }
      }

      const [items, payments] = await Promise.all([
        txSalesRepo.listItemsBySaleId(header.id),
        txSalesRepo.listPaymentsBySaleId(header.id),
      ]);

      return toSaleDto(updatedHeader, items, payments);
    });
  }

  async reverse(
    idOrNo: string,
    reason: string,
    actor: { userId: string; userName: string },
  ): Promise<SaleRecordDto> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const header = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Sale invoice not found.');
      }
      if (header.status !== 'Posted') {
        throw new ConflictError(`Only Posted invoices can be reversed (current: ${header.status}).`);
      }

      const items = await txSalesRepo.listItemsBySaleId(header.id);
      const txProductsRepo = new DrizzleProductsRepository(tx);
      const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);
      const txCustomersRepo = new DrizzleCustomersRepository(tx);
      const txFarmersRepo = new DrizzleFarmersRepository(tx);

      const customer = header.customerId
        ? await txCustomersRepo.findByIdForUpdate(header.customerId)
        : null;
      if (header.customerId && !customer) {
        throw new NotFoundError('Customer not found.');
      }
      const farmer = header.farmerId
        ? await txFarmersRepo.findByIdForUpdate(header.farmerId)
        : null;
      if (header.farmerId && !farmer) {
        throw new NotFoundError('Farmer not found.');
      }

      const storeCodes = items
        .filter((i) => i.itemSource === 'store')
        .map((i) => i.productCode);
      const cmdCodes = items
        .filter((i) => i.itemSource === 'aarat')
        .map((i) => i.commodityCode ?? i.productCode);

      const lockedProducts =
        storeCodes.length > 0 ? await txProductsRepo.findByCodesForUpdate(storeCodes) : [];
      const productByCode = new Map<string, StoredProduct>();
      for (const p of lockedProducts) {
        productByCode.set(p.code.toUpperCase(), p);
      }
      const commodityByCode = await this.lockCommoditiesByCodes(txCommoditiesRepo, cmdCodes);

      const todayIso = toIsoDate(new Date());
      for (const item of items) {
        if (item.itemSource === 'aarat') {
          const cCode = (item.commodityCode ?? item.productCode).toUpperCase();
          const cmd = commodityByCode.get(cCode);
          if (!cmd) continue;
          const mannRestore = parseDecimal(item.qtyInMann ?? item.qty);
          const nextMannStr = toDbMann(parseDecimal(cmd.availMann).plus(mannRestore));
          const updatedCmd = await txCommoditiesRepo.updateStockAndAvgRate(
            cmd.id,
            nextMannStr,
            cmd.avgRatePerMann,
          );
          commodityByCode.set(cCode, updatedCmd);

          const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
          await txCommoditiesRepo.createMovement({
            movementNo: movNo,
            commodityId: cmd.id,
            commodityCode: cmd.code,
            movementDate: todayIso,
            referenceNo: header.saleNo,
            type: 'Reversal',
            partyOrDescription: `Reversal of ${header.saleNo}: ${reason}`,
            qtyChangeMann: toDbMann(mannRestore),
            balanceAfterMann: nextMannStr,
            createdByUserId: actor.userId,
          });
        } else {
          const prod = productByCode.get(item.productCode.toUpperCase());
          if (!prod) continue;
          const nextQtyStr = toDbQty(parseDecimal(prod.availableQty).plus(parseDecimal(item.qty)));
          const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
            prod.id,
            nextQtyStr,
            prod.purchasePrice,
          );
          productByCode.set(updatedProd.code.toUpperCase(), updatedProd);

          const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
          await txProductsRepo.createMovement({
            movementNo,
            productId: prod.id,
            productCode: prod.code,
            movementDate: todayIso,
            referenceNo: header.saleNo,
            type: 'Reversal',
            partyOrDescription: `Reversal of ${header.saleNo}: ${reason}`,
            qtyIn: toDbQty(item.qty),
            qtyOut: '0.000',
            balanceAfter: nextQtyStr,
            createdByUserId: actor.userId,
          });
        }
      }

      const unreceived = subMoney(header.totalAmount, header.receivedAmount);
      const creditToRestore = addMoney(unreceived, header.advanceApplied);

      if (customer && compareDecimal(creditToRestore, 0) > 0) {
        const storeObligation = addMoney(header.storePortion, header.cashGiven);
        const { storeShareStr, aaratShareStr } = allocateAcrossDivisions(
          creditToRestore,
          storeObligation,
          parseDecimal(header.aaratPortion),
          storeObligation,
          parseDecimal(header.aaratPortion),
        );

        if (compareDecimal(storeShareStr, 0) > 0) {
          const nextCustBal = toDbMoney(subMoney(customer.storeBalance, storeShareStr));
          await txCustomersRepo.createStoreKhataEntry({
            customerId: customer.id,
            entryDate: todayIso,
            referenceNo: header.saleNo,
            entryType: 'Reversal',
            description: `Reversal of sale ${header.saleNo}: ${reason}`,
            debit: '0.00',
            credit: storeShareStr,
            runningBalance: nextCustBal,
            method: null,
            recordedByName: actor.userName,
          });
          await txCustomersRepo.updateStoreBalance(customer.id, nextCustBal, new Date());
        }

        if (compareDecimal(aaratShareStr, 0) > 0) {
          const nextAaratBal = toDbMoney(subMoney(customer.aaratBalance, aaratShareStr));
          await txCustomersRepo.createAaratKhataEntry({
            customerId: customer.id,
            entryDate: todayIso,
            referenceNo: header.saleNo,
            entryType: 'Reversal',
            description: `Reversal of sale ${header.saleNo}: ${reason}`,
            debit: '0.00',
            credit: aaratShareStr,
            runningBalance: nextAaratBal,
            method: null,
            recordedByName: actor.userName,
          });
          await txCustomersRepo.updateAaratBalance(customer.id, nextAaratBal, new Date());
        }
      } else if (farmer && compareDecimal(unreceived, 0) > 0) {
        const creditStr = toDbMoney(unreceived);
        await txFarmersRepo.createKhataEntry({
          farmerId: farmer.id,
          entryDate: todayIso,
          referenceNo: header.saleNo,
          entryType: 'Reversal',
          description: `Reversal of sale ${header.saleNo}: ${reason}`,
          deductions: '0.00',
          debit: '0.00',
          credit: creditStr,
          runningBalance: '0.00',
          method: null,
          recordedByName: actor.userName,
        });
        const nextFrmBal = await txFarmersRepo.resequenceKhataBalances(farmer.id);
        await txFarmersRepo.updatePayableAndLastPurchase(farmer.id, nextFrmBal, new Date());
      }

      const reversedHeader = await txSalesRepo.markReversed(header.id, reason, new Date());
      const payments = await txSalesRepo.listPaymentsBySaleId(header.id);
      return toSaleDto(reversedHeader, items, payments);
    });
  }

  async deleteSale(
    idOrNo: string,
    actor: { userId: string; userName: string },
  ): Promise<{ deletedId: string }> {
    return this.repo.withTransaction(async (tx, txSalesRepo) => {
      const header = await txSalesRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Sale invoice not found.');
      }

      if (header.status === 'Draft') {
        await txSalesRepo.deleteById(header.id);
        return { deletedId: header.saleNo };
      }

      const items = await txSalesRepo.listItemsBySaleId(header.id);
      const txProductsRepo = new DrizzleProductsRepository(tx);
      const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);
      const txCustomersRepo = new DrizzleCustomersRepository(tx);
      const txFarmersRepo = new DrizzleFarmersRepository(tx);

      const customer = header.customerId
        ? await txCustomersRepo.findByIdForUpdate(header.customerId)
        : null;
      if (header.customerId && !customer) {
        throw new NotFoundError('Customer not found.');
      }
      const farmer = header.farmerId
        ? await txFarmersRepo.findByIdForUpdate(header.farmerId)
        : null;
      if (header.farmerId && !farmer) {
        throw new NotFoundError('Farmer not found.');
      }

      const storeCodes = items
        .filter((i) => i.itemSource === 'store')
        .map((i) => i.productCode);
      const cmdCodes = items
        .filter((i) => i.itemSource === 'aarat')
        .map((i) => i.commodityCode ?? i.productCode);

      const lockedProducts =
        storeCodes.length > 0 ? await txProductsRepo.findByCodesForUpdate(storeCodes) : [];
      const productByCode = new Map<string, StoredProduct>();
      const productIds: string[] = [];
      for (const p of lockedProducts) {
        productByCode.set(p.code.toUpperCase(), p);
        productIds.push(p.id);
      }

      const commodityByCode = await this.lockCommoditiesByCodes(txCommoditiesRepo, cmdCodes);
      const commodityIds = [...commodityByCode.values()].map((c) => c.id);

      const existingPayments = await txSalesRepo.listPaymentsBySaleId(header.id);
      const totalDeletedCash = sumMoney(existingPayments.map((p) => p.amount));

      if (header.status === 'Posted') {
        for (const item of items) {
          if (item.itemSource === 'aarat') {
            const cCode = (item.commodityCode ?? item.productCode).toUpperCase();
            const cmd = commodityByCode.get(cCode);
            if (!cmd) continue;
            const mannRestore = parseDecimal(item.qtyInMann ?? item.qty);
            const nextMannStr = toDbMann(parseDecimal(cmd.availMann).plus(mannRestore));
            const updatedCmd = await txCommoditiesRepo.updateStockAndAvgRate(
              cmd.id,
              nextMannStr,
              cmd.avgRatePerMann,
            );
            commodityByCode.set(cCode, updatedCmd);
          } else {
            const prod = productByCode.get(item.productCode.toUpperCase());
            if (!prod) continue;
            const nextQtyStr = toDbQty(parseDecimal(prod.availableQty).plus(parseDecimal(item.qty)));
            const updatedProd = await txProductsRepo.updateStockAndPurchasePrice(
              prod.id,
              nextQtyStr,
              prod.purchasePrice,
            );
            productByCode.set(updatedProd.code.toUpperCase(), updatedProd);
          }
        }
      }

      const deletedPayRefs = await txCustomersRepo.deleteStorePaymentsBySaleId(header.id);

      if (productIds.length > 0) {
        const removedMovements = await txProductsRepo.tryDeleteMovementsByReference(
          productIds,
          header.saleNo,
        );
        if (!removedMovements && header.status === 'Posted') {
          const todayIso = toIsoDate(new Date());
          for (const item of items.filter((i) => i.itemSource === 'store')) {
            const prod = productByCode.get(item.productCode.toUpperCase());
            if (!prod) continue;
            const movementNo = await nextDocumentSequence(tx, 'MOV', { padLength: 4 });
            await txProductsRepo.createMovement({
              movementNo,
              productId: prod.id,
              productCode: prod.code,
              movementDate: todayIso,
              referenceNo: header.saleNo,
              type: 'Reversal',
              partyOrDescription: `Deleted sale ${header.saleNo}`,
              qtyIn: toDbQty(item.qty),
              qtyOut: '0.000',
              balanceAfter: prod.availableQty,
              createdByUserId: actor.userId,
            });
          }
        }
      }

      if (commodityIds.length > 0) {
        const removedCmdMovs = await txCommoditiesRepo.tryDeleteMovementsByReference(
          commodityIds,
          header.saleNo,
        );
        if (!removedCmdMovs && header.status === 'Posted') {
          const todayIso = toIsoDate(new Date());
          for (const item of items.filter((i) => i.itemSource === 'aarat')) {
            const cCode = (item.commodityCode ?? item.productCode).toUpperCase();
            const cmd = commodityByCode.get(cCode);
            if (!cmd) continue;
            const mannRestore = parseDecimal(item.qtyInMann ?? item.qty);
            const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
            await txCommoditiesRepo.createMovement({
              movementNo: movNo,
              commodityId: cmd.id,
              commodityCode: cmd.code,
              movementDate: todayIso,
              referenceNo: header.saleNo,
              type: 'Reversal',
              partyOrDescription: `Deleted sale ${header.saleNo}`,
              qtyChangeMann: toDbMann(mannRestore),
              balanceAfterMann: cmd.availMann,
              createdByUserId: actor.userId,
            });
          }
        }
      }

      if (customer) {
        const storeObligation = addMoney(header.storePortion, header.cashGiven);
        if (header.status === 'Posted') {
          const { storeShareStr: storePaidRestore, aaratShareStr: aaratPaidRestore } =
            allocateAcrossDivisions(
              totalDeletedCash,
              storeObligation,
              parseDecimal(header.aaratPortion),
              storeObligation,
              parseDecimal(header.aaratPortion),
            );

          if (compareDecimal(storeObligation, 0) > 0) {
            const nextStoreBal = toDbMoney(
              addMoney(subMoney(customer.storeBalance, storeObligation), storePaidRestore),
            );
            await txCustomersRepo.updateStoreBalance(customer.id, nextStoreBal, new Date());
          }
          if (compareDecimal(header.aaratPortion, 0) > 0) {
            const nextAaratBal = toDbMoney(
              addMoney(subMoney(customer.aaratBalance, header.aaratPortion), aaratPaidRestore),
            );
            await txCustomersRepo.updateAaratBalance(customer.id, nextAaratBal, new Date());
          }
        }

        if (compareDecimal(storeObligation, 0) > 0 || header.saleDivision !== 'aarat') {
          await txCustomersRepo.deleteStoreKhataEntriesForDocument(
            customer.id,
            header.saleNo,
            deletedPayRefs,
          );
        }
        if (compareDecimal(header.aaratPortion, 0) > 0) {
          await txCustomersRepo.deleteAaratKhataEntriesForDocument(
            customer.id,
            header.saleNo,
            deletedPayRefs,
          );
        }
      } else if (farmer) {
        await txFarmersRepo.deleteKhataEntriesForDocument(
          farmer.id,
          header.saleNo,
          deletedPayRefs,
        );
        const nextFrmBal = await txFarmersRepo.resequenceKhataBalances(farmer.id);
        await txFarmersRepo.updatePayableAndLastPurchase(farmer.id, nextFrmBal, new Date());
      }

      await txSalesRepo.deleteById(header.id);
      return { deletedId: header.saleNo };
    });
  }
}

export const defaultSalesService = new SalesService();
