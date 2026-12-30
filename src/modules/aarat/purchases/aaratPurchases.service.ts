import type { DbExecutor } from '../../../core/database/db.js';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../../core/errors/AppError.js';
import {
  addMoney,
  calculateAaratGrossAmount,
  calculateWeightedAverageCost,
  compareDecimal,
  convertKgToMann,
  parseDecimal,
  reconcileWeightedAverageCostAfterEdit,
  revertWeightedAverageCost,
  subMoney,
  sumMoney,
  toDbMann,
  toDbMoney,
  toDbWeight,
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
import { DrizzleCommoditiesRepository } from '../commodities/commodities.repository.js';
import { DrizzleFarmersRepository } from '../farmers/farmers.repository.js';
import {
  defaultAaratPurchasesRepository,
  DrizzleAaratPurchasesRepository,
  type SaveAaratDeductionData,
} from './aaratPurchases.repository.js';
import type {
  AaratPurchasePaymentInput,
  SaveAaratPurchaseInput,
} from './aaratPurchases.schema.js';
import type {
  AaratDeductionDto,
  AaratPaymentDto,
  AaratPurchaseDto,
  AaratPurchaseListSummary,
  StoredAaratDeduction,
  StoredAaratFarmerPayment,
  StoredAaratPurchaseHeader,
} from './aaratPurchases.types.js';

function mapDeduction(d: StoredAaratDeduction): AaratDeductionDto {
  return {
    id: d.id,
    type: d.type,
    description: d.description,
    amount: toMoneyNumber(d.amount),
  };
}

function mapPayment(p: StoredAaratFarmerPayment): AaratPaymentDto {
  return {
    id: p.paymentNo,
    date: formatDisplayDate(p.paymentDate),
    reference: p.reference,
    method: p.method,
    amount: toMoneyNumber(p.amount),
    recordedBy: p.recordedByName,
    ...(p.notes ? { notes: p.notes } : {}),
  };
}

function toAaratPurchaseDto(
  header: StoredAaratPurchaseHeader,
  deductions: StoredAaratDeduction[],
  payments: StoredAaratFarmerPayment[],
): AaratPurchaseDto {
  return {
    id: header.purchaseNo,
    date: formatDisplayDate(header.purchaseDate),
    isoDate: header.purchaseDate,
    farmerCode: header.farmerCode,
    farmerName: header.farmerName,
    village: header.village,
    phone: header.phone,
    commodityCode: header.commodityCode,
    commodityName: header.commodityName,
    grossWeightKg: toQtyNumber(header.grossWeightKg),
    bardanaKg: toQtyNumber(header.bardanaKg),
    netWeightKg: toQtyNumber(header.netWeightKg),
    ratePer40Kg: toMoneyNumber(header.ratePer40Kg),
    grossAmount: toMoneyNumber(header.grossAmount),
    deductions: deductions.map(mapDeduction),
    totalDeductions: toMoneyNumber(header.totalDeductions),
    netPayable: toMoneyNumber(header.netPayable),
    advanceAdjusted: toMoneyNumber(header.advanceAdjusted),
    paidAmount: toMoneyNumber(header.paidAmount),
    status: header.status,
    ...(header.vehicleRef ? { vehicleRef: header.vehicleRef } : {}),
    ...(header.lotRef ? { lotRef: header.lotRef } : {}),
    ...(header.notes ? { notes: header.notes } : {}),
    payments: payments.map(mapPayment),
  };
}

export class AaratPurchasesService {
  private readonly repo: DrizzleAaratPurchasesRepository;

  constructor(repo: DrizzleAaratPurchasesRepository = defaultAaratPurchasesRepository) {
    this.repo = repo;
  }

  async list(options?: {
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<AaratPurchaseDto[]> {
    const { headers, deductionsByPurchaseId, paymentsByPurchaseId } = await this.repo.list(options);
    return headers.map((h) =>
      toAaratPurchaseDto(
        h,
        deductionsByPurchaseId.get(h.id) ?? [],
        paymentsByPurchaseId.get(h.id) ?? [],
      ),
    );
  }

  async listPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    commodity?: string | undefined;
    farmer?: string | undefined;
    paymentStatus?: string | undefined;
    status?: string | undefined;
    sortBy?: 'default' | 'net-desc' | 'rem-desc' | undefined;
  }): Promise<PaginatedResult<AaratPurchaseDto, AaratPurchaseListSummary>> {
    const all = await this.list();
    const getTotals = (p: AaratPurchaseDto) => {
      const ded = p.deductions.reduce((s, d) => s + d.amount, 0);
      const net = Math.max(0, p.grossAmount - ded);
      const advAdj = p.advanceAdjusted ?? 0;
      const settled = advAdj + p.paidAmount;
      const rem = Math.max(0, net - settled);
      const payStatus = settled === 0 ? 'Unpaid' : rem === 0 ? 'Paid' : 'Partially Paid';
      return { ded, net, advAdj, settled, rem, payStatus };
    };

    const active = all.filter((p) => p.status !== 'Reversed');
    let totalNet = 0;
    let totalPaid = 0;
    let totalNetMann = 0;
    active.forEach((p) => {
      const t = getTotals(p);
      totalNet += t.net;
      totalPaid += t.settled;
      totalNetMann += p.netWeightKg / 40;
    });

    const summary: AaratPurchaseListSummary = {
      totalNet,
      totalPaid,
      remaining: Math.max(0, totalNet - totalPaid),
      totalNetMann,
      commodities: Array.from(new Set(all.map((p) => p.commodityName))),
      farmers: Array.from(new Set(all.map((p) => p.farmerName))),
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const cmd = options.commodity ?? 'all';
    const frm = options.farmer ?? 'all';
    const payFilter = options.paymentStatus ?? 'all';
    const stFilter = options.status ?? 'all';

    let filtered = all.filter((p) => {
      const t = getTotals(p);
      const okQ =
        !q ||
        p.id.toLowerCase().includes(q) ||
        p.farmerName.toLowerCase().includes(q) ||
        p.commodityName.toLowerCase().includes(q);
      const okC = cmd === 'all' || p.commodityName === cmd;
      const okF = frm === 'all' || p.farmerName === frm;
      const okP = payFilter === 'all' || t.payStatus === payFilter;
      const okS = stFilter === 'all' || p.status === stFilter;
      return okQ && okC && okF && okP && okS;
    });

    if (options.sortBy === 'net-desc') {
      filtered = [...filtered].sort((a, b) => getTotals(b).net - getTotals(a).net);
    } else if (options.sortBy === 'rem-desc') {
      filtered = [...filtered].sort((a, b) => getTotals(b).rem - getTotals(a).rem);
    }

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async getById(idOrNo: string): Promise<AaratPurchaseDto> {
    const found = await this.repo.findByIdOrNo(idOrNo);
    if (!found) {
      throw new NotFoundError('Aarat purchase not found.');
    }
    return toAaratPurchaseDto(found.header, found.deductions, found.payments);
  }

  async create(
    input: SaveAaratPurchaseInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratPurchaseDto> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const purchaseNo = await nextDocumentSequence(tx, 'ARP', { padLength: 4 });
      return this.persistAndMaybePost(tx, txRepo, null, purchaseNo, input, actor);
    });
  }

  async updateDraftOrPost(
    idOrNo: string,
    input: SaveAaratPurchaseInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratPurchaseDto> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const existing = await txRepo.findByIdOrNoForUpdate(idOrNo);
      if (!existing) {
        throw new NotFoundError('Aarat purchase not found.');
      }
      if (existing.status === 'Reversed') {
        throw new ConflictError(
          `Aarat purchase ${existing.purchaseNo} is Reversed and cannot be edited.`,
        );
      }
      if (existing.status === 'Posted') {
        return this.editPostedAaratPurchase(tx, txRepo, existing, input, actor);
      }
      return this.persistAndMaybePost(tx, txRepo, existing.id, existing.purchaseNo, input, actor);
    });
  }

  private async editPostedAaratPurchase(
    tx: DbExecutor,
    txPurchasesRepo: DrizzleAaratPurchasesRepository,
    existing: StoredAaratPurchaseHeader,
    input: SaveAaratPurchaseInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratPurchaseDto> {
    if (input.status === 'Draft') {
      throw new ConflictError(
        `Posted Aarat purchase ${existing.purchaseNo} cannot be changed back to Draft. Reverse or delete it instead.`,
      );
    }

    const grossWt = parseDecimal(input.grossWeightKg, 'grossWeightKg');
    const bardanaWt = parseDecimal(input.bardanaKg, 'bardanaKg');
    if (bardanaWt.gte(grossWt)) {
      throw new ValidationError('Bardana deduction weight must be strictly less than gross weight.');
    }

    const netWtDec = grossWt.minus(bardanaWt);
    const netWtStr = toDbWeight(netWtDec);
    const grossWtStr = toDbWeight(grossWt);
    const bardanaWtStr = toDbWeight(bardanaWt);
    const rateStr = toDbMoney(input.ratePer40Kg, 'ratePer40Kg');

    const grossAmountDec = calculateAaratGrossAmount(netWtDec, rateStr);
    const grossAmountStr = toDbMoney(grossAmountDec);

    const deductionData: SaveAaratDeductionData[] = input.deductions.map((d) => ({
      type: d.type,
      description: d.description,
      amount: toDbMoney(d.amount, `deduction:${d.type}`),
    }));
    const totalDeductionsDec = sumMoney(deductionData.map((d) => d.amount));
    const totalDeductionsStr = toDbMoney(totalDeductionsDec);

    const netPayableDec = subMoney(grossAmountDec, totalDeductionsDec);
    if (netPayableDec.lt(0)) {
      throw new ValidationError(
        `Total deductions (PKR ${totalDeductionsStr}) cannot exceed gross commodity value (PKR ${grossAmountStr}).`,
      );
    }
    const netPayableStr = toDbMoney(netPayableDec);

    if (netPayableDec.lt(parseDecimal(existing.paidAmount))) {
      throw new ConflictError(
        `Net payable (PKR ${netPayableStr}) cannot be less than already paid amount (PKR ${existing.paidAmount}).`,
      );
    }

    const txFarmersRepo = new DrizzleFarmersRepository(tx);
    const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

    const farmerLookup = await txFarmersRepo.findByCodeOrName(input.farmerCode);
    if (!farmerLookup) {
      throw new NotFoundError(`Farmer "${input.farmerCode}" not found.`);
    }
    const newFarmer = await txFarmersRepo.findByIdForUpdate(farmerLookup.id);
    if (!newFarmer) {
      throw new NotFoundError('Farmer not found.');
    }
    if (newFarmer.status !== 'Active') {
      throw new ConflictError(`Farmer ${newFarmer.code} is Inactive.`);
    }

    const farmerChanged = newFarmer.id !== existing.farmerId;
    if (farmerChanged && parseDecimal(existing.paidAmount).gt(0)) {
      throw new ConflictError(
        `Cannot change farmer on ${existing.purchaseNo} because payments (PKR ${existing.paidAmount}) are already recorded.`,
      );
    }

    const newCommodity = await txCommoditiesRepo.findByCodeForUpdate(input.commodityCode);
    if (!newCommodity) {
      throw new NotFoundError(`Commodity "${input.commodityCode}" not found.`);
    }
    if (newCommodity.status !== 'Active') {
      throw new ConflictError(`Commodity ${newCommodity.code} is Inactive.`);
    }

    const commodityChanged = newCommodity.id !== existing.commodityId;
    const oldCommodity = commodityChanged
      ? await txCommoditiesRepo.findByIdForUpdate(existing.commodityId)
      : newCommodity;
    if (!oldCommodity) {
      throw new NotFoundError('Original commodity not found.');
    }

    const oldMann = convertKgToMann(existing.netWeightKg, existing.kgPerMann);
    const oldMannRate = oldMann.gt(0) ? parseDecimal(existing.grossAmount).div(oldMann) : parseDecimal(0);
    const newMann = convertKgToMann(netWtDec, newCommodity.kgPerMann);
    const newMannRate = newMann.gt(0) ? grossAmountDec.div(newMann) : parseDecimal(0);

    if (commodityChanged) {
      if (parseDecimal(oldCommodity.availMann).lt(oldMann)) {
        throw new ConflictError(
          `Cannot change commodity on ${existing.purchaseNo}: stock for ${oldCommodity.code} has already been sold or adjusted.`,
        );
      }
    } else {
      const nextSameAvail = parseDecimal(oldCommodity.availMann).minus(oldMann).plus(newMann);
      if (nextSameAvail.lt(0)) {
        throw new ConflictError(
          `Cannot edit ${existing.purchaseNo}: resulting stock for ${oldCommodity.code} would drop below zero.`,
        );
      }
    }

    const oldFarmer = farmerChanged
      ? await txFarmersRepo.findByIdForUpdate(existing.farmerId)
      : newFarmer;
    if (!oldFarmer) {
      throw new NotFoundError('Original farmer not found.');
    }

    const deltaPayable = netPayableDec.minus(parseDecimal(existing.netPayable));
    const oldBalanceWithoutBill = subMoney(oldFarmer.currentPayable, existing.netPayable);
    let nextAdvanceAdjustedStr = '0.00';
    if (input.adjustAgainstAdvance) {
      const priorAdv = farmerChanged
        ? parseDecimal(newFarmer.currentPayable).lt(0)
          ? parseDecimal(newFarmer.currentPayable).abs()
          : parseDecimal(0)
        : oldBalanceWithoutBill.lt(0)
          ? oldBalanceWithoutBill.abs()
          : parseDecimal(0);
      const maxRoom = subMoney(netPayableDec, existing.paidAmount);
      nextAdvanceAdjustedStr = toDbMoney(maxRoom.lte(priorAdv) ? maxRoom : priorAdv);
    }

    const purchaseDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const commodityDisplayName = `${newCommodity.name} — ${newCommodity.variety}`;

    // Reconcile commodity stock & weighted average Mann cost
    if (commodityChanged) {
      const nextOldAvail = toDbMann(parseDecimal(oldCommodity.availMann).minus(oldMann));
      const nextOldAvg = toDbMoney(
        revertWeightedAverageCost(oldCommodity.availMann, oldCommodity.avgRatePerMann, oldMann, oldMannRate),
      );
      await txCommoditiesRepo.updateStockAndAvgRate(oldCommodity.id, nextOldAvail, nextOldAvg);

      const oldMovNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
      await txCommoditiesRepo.createMovement({
        movementNo: oldMovNo,
        commodityId: oldCommodity.id,
        commodityCode: oldCommodity.code,
        movementDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        type: 'Reversal',
        partyOrDescription: `Commodity changed on ${existing.purchaseNo} -> ${newCommodity.code}`,
        qtyChangeMann: toDbMann(oldMann.neg()),
        balanceAfterMann: nextOldAvail,
        createdByUserId: actor.userId,
      });

      const nextNewAvail = toDbMann(parseDecimal(newCommodity.availMann).plus(newMann));
      const nextNewAvg = toDbMoney(
        calculateWeightedAverageCost(newCommodity.availMann, newCommodity.avgRatePerMann, newMann, newMannRate),
      );
      await txCommoditiesRepo.updateStockAndAvgRate(newCommodity.id, nextNewAvail, nextNewAvg);

      const newMovNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
      await txCommoditiesRepo.createMovement({
        movementNo: newMovNo,
        commodityId: newCommodity.id,
        commodityCode: newCommodity.code,
        movementDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        type: 'Aarat Purchase',
        partyOrDescription: `${newFarmer.name} (${netWtStr} kg net)`,
        qtyChangeMann: toDbMann(newMann),
        balanceAfterMann: nextNewAvail,
        createdByUserId: actor.userId,
      });
    } else {
      const nextAvail = toDbMann(parseDecimal(oldCommodity.availMann).minus(oldMann).plus(newMann));
      const nextAvg = toDbMoney(
        reconcileWeightedAverageCostAfterEdit(
          oldCommodity.availMann,
          oldCommodity.avgRatePerMann,
          oldMann,
          oldMannRate,
          newMann,
          newMannRate,
        ),
      );
      await txCommoditiesRepo.updateStockAndAvgRate(oldCommodity.id, nextAvail, nextAvg);

      const mannDiff = newMann.minus(oldMann);
      if (!mannDiff.isZero()) {
        const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
        await txCommoditiesRepo.createMovement({
          movementNo: movNo,
          commodityId: oldCommodity.id,
          commodityCode: oldCommodity.code,
          movementDate: purchaseDate,
          referenceNo: existing.purchaseNo,
          type: 'Adjustment',
          partyOrDescription: `Purchase edited — ${newFarmer.name} (${netWtStr} kg net)`,
          qtyChangeMann: toDbMann(mannDiff),
          balanceAfterMann: nextAvail,
          createdByUserId: actor.userId,
        });
      }
    }

    const saved = await txPurchasesRepo.replaceDraftHeaderAndDeductions(
      existing.id,
      {
        purchaseDate,
        farmerId: newFarmer.id,
        farmerCode: newFarmer.code,
        farmerName: newFarmer.name,
        village: newFarmer.village,
        phone: newFarmer.phone,
        commodityId: newCommodity.id,
        commodityCode: newCommodity.code,
        commodityName: commodityDisplayName,
        grossWeightKg: grossWtStr,
        bardanaKg: bardanaWtStr,
        netWeightKg: netWtStr,
        kgPerMann: newCommodity.kgPerMann,
        ratePer40Kg: rateStr,
        grossAmount: grossAmountStr,
        totalDeductions: totalDeductionsStr,
        netPayable: netPayableStr,
        advanceAdjusted: nextAdvanceAdjustedStr,
        paidAmount: existing.paidAmount,
        status: 'Posted',
        vehicleRef: input.vehicleRef ?? null,
        lotRef: input.lotRef ?? null,
        notes: input.notes ?? null,
        postedAt: existing.postedAt ?? new Date(),
      },
      deductionData,
    );

    const txTime = new Date(`${purchaseDate}T12:00:00Z`);
    if (farmerChanged) {
      await txFarmersRepo.createKhataEntry({
        farmerId: oldFarmer.id,
        entryDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        entryType: 'Reversal',
        description: `Purchase ${existing.purchaseNo} reassigned to ${newFarmer.name}`,
        deductions: '0.00',
        debit: existing.netPayable,
        credit: '0.00',
        runningBalance: '0.00',
        method: null,
        recordedByName: actor.userName,
      });
      const finalOldBal = await txFarmersRepo.resequenceKhataBalances(oldFarmer.id);
      await txFarmersRepo.updatePayableAndLastPurchase(oldFarmer.id, finalOldBal, txTime);

      await txFarmersRepo.createKhataEntry({
        farmerId: newFarmer.id,
        entryDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        entryType: 'Purchase',
        description: `Crop arrival ${existing.purchaseNo} — ${newCommodity.name} (${netWtStr} kg)`,
        deductions: totalDeductionsStr,
        debit: '0.00',
        credit: netPayableStr,
        runningBalance: '0.00',
        method: null,
        recordedByName: actor.userName,
      });
      const finalNewBal = await txFarmersRepo.resequenceKhataBalances(newFarmer.id);
      await txFarmersRepo.updatePayableAndLastPurchase(newFarmer.id, finalNewBal, txTime);
    } else if (!deltaPayable.isZero()) {
      await txFarmersRepo.createKhataEntry({
        farmerId: oldFarmer.id,
        entryDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        entryType: 'Adjustment',
        description: `Edited crop arrival ${existing.purchaseNo} (net value ${existing.netPayable} -> ${netPayableStr})`,
        deductions: '0.00',
        debit: deltaPayable.lt(0) ? toDbMoney(deltaPayable.abs()) : '0.00',
        credit: deltaPayable.gt(0) ? toDbMoney(deltaPayable) : '0.00',
        runningBalance: '0.00',
        method: null,
        recordedByName: actor.userName,
      });
      const finalOldBal = await txFarmersRepo.resequenceKhataBalances(oldFarmer.id);
      await txFarmersRepo.updatePayableAndLastPurchase(oldFarmer.id, finalOldBal, txTime);
    }

    const payments = await txPurchasesRepo.listPaymentsByPurchaseId(saved.header.id);
    return toAaratPurchaseDto(saved.header, saved.deductions, payments);
  }

  private async persistAndMaybePost(
    tx: DbExecutor,
    txPurchasesRepo: DrizzleAaratPurchasesRepository,
    existingPurchaseId: string | null,
    purchaseNo: string,
    input: SaveAaratPurchaseInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratPurchaseDto> {
    const grossWt = parseDecimal(input.grossWeightKg, 'grossWeightKg');
    const bardanaWt = parseDecimal(input.bardanaKg, 'bardanaKg');
    if (bardanaWt.gte(grossWt)) {
      throw new ValidationError('Bardana deduction weight must be strictly less than gross weight.');
    }

    const netWtDec = grossWt.minus(bardanaWt);
    const netWtStr = toDbWeight(netWtDec);
    const grossWtStr = toDbWeight(grossWt);
    const bardanaWtStr = toDbWeight(bardanaWt);
    const rateStr = toDbMoney(input.ratePer40Kg, 'ratePer40Kg');

    const grossAmountDec = calculateAaratGrossAmount(netWtDec, rateStr);
    const grossAmountStr = toDbMoney(grossAmountDec);

    const deductionData: SaveAaratDeductionData[] = input.deductions.map((d) => ({
      type: d.type,
      description: d.description,
      amount: toDbMoney(d.amount, `deduction:${d.type}`),
    }));
    const totalDeductionsDec = sumMoney(deductionData.map((d) => d.amount));
    const totalDeductionsStr = toDbMoney(totalDeductionsDec);

    const netPayableDec = subMoney(grossAmountDec, totalDeductionsDec);
    if (netPayableDec.lt(0)) {
      throw new ValidationError(
        `Total deductions (PKR ${totalDeductionsStr}) cannot exceed gross commodity value (PKR ${grossAmountStr}).`,
      );
    }
    const netPayableStr = toDbMoney(netPayableDec);

    const txFarmersRepo = new DrizzleFarmersRepository(tx);
    const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

    const farmerLookup = await txFarmersRepo.findByCodeOrName(input.farmerCode);
    if (!farmerLookup) {
      throw new NotFoundError(`Farmer "${input.farmerCode}" not found.`);
    }
    const farmer = await txFarmersRepo.findByIdForUpdate(farmerLookup.id);
    if (!farmer) {
      throw new NotFoundError('Farmer not found.');
    }
    if (input.status === 'Posted' && farmer.status !== 'Active') {
      throw new ConflictError(`Farmer ${farmer.code} is Inactive.`);
    }

    const commodity = await txCommoditiesRepo.findByCodeForUpdate(input.commodityCode);
    if (!commodity) {
      throw new NotFoundError(`Commodity "${input.commodityCode}" not found.`);
    }
    if (input.status === 'Posted' && commodity.status !== 'Active') {
      throw new ConflictError(`Commodity ${commodity.code} is Inactive.`);
    }

    const purchaseDate = resolveDocumentIsoDate(input.isoDate, input.date);
    const commodityDisplayName = `${commodity.name} — ${commodity.variety}`;

    if (input.status === 'Draft') {
      const draftData = {
        purchaseDate,
        farmerId: farmer.id,
        farmerCode: farmer.code,
        farmerName: farmer.name,
        village: farmer.village,
        phone: farmer.phone,
        commodityId: commodity.id,
        commodityCode: commodity.code,
        commodityName: commodityDisplayName,
        grossWeightKg: grossWtStr,
        bardanaKg: bardanaWtStr,
        netWeightKg: netWtStr,
        kgPerMann: commodity.kgPerMann,
        ratePer40Kg: rateStr,
        grossAmount: grossAmountStr,
        totalDeductions: totalDeductionsStr,
        netPayable: netPayableStr,
        advanceAdjusted: '0.00',
        paidAmount: '0.00',
        status: 'Draft' as const,
        vehicleRef: input.vehicleRef ?? null,
        lotRef: input.lotRef ?? null,
        notes: input.notes ?? null,
        postedAt: null,
      };

      const saved =
        existingPurchaseId === null
          ? await txPurchasesRepo.createHeaderAndDeductions(
              { ...draftData, purchaseNo, createdByUserId: actor.userId },
              deductionData,
            )
          : await txPurchasesRepo.replaceDraftHeaderAndDeductions(
              existingPurchaseId,
              draftData,
              deductionData,
            );

      return toAaratPurchaseDto(saved.header, saved.deductions, []);
    }

    // Status === 'Posted'
    const priorBalDec = parseDecimal(farmer.currentPayable);
    const priorAdvanceAvail = priorBalDec.lt(0) ? priorBalDec.abs() : parseDecimal(0);
    const advanceAdjustedDec = input.adjustAgainstAdvance
      ? netPayableDec.lte(priorAdvanceAvail)
        ? netPayableDec
        : priorAdvanceAvail
      : parseDecimal(0);
    const advanceAdjustedStr = toDbMoney(advanceAdjustedDec);
    const netSettlementDue = subMoney(netPayableDec, advanceAdjustedDec);

    const paidAmountStr = toDbMoney(input.paidAmount, 'paidAmount');
    if (parseDecimal(paidAmountStr).gt(netSettlementDue)) {
      throw new ValidationError(
        `Paid amount (PKR ${paidAmountStr}) exceeds remaining payable after prior advance adjustment (PKR ${toDbMoney(netSettlementDue)}).`,
      );
    }

    const postedData = {
      purchaseDate,
      farmerId: farmer.id,
      farmerCode: farmer.code,
      farmerName: farmer.name,
      village: farmer.village,
      phone: farmer.phone,
      commodityId: commodity.id,
      commodityCode: commodity.code,
      commodityName: commodityDisplayName,
      grossWeightKg: grossWtStr,
      bardanaKg: bardanaWtStr,
      netWeightKg: netWtStr,
      kgPerMann: commodity.kgPerMann,
      ratePer40Kg: rateStr,
      grossAmount: grossAmountStr,
      totalDeductions: totalDeductionsStr,
      netPayable: netPayableStr,
      advanceAdjusted: advanceAdjustedStr,
      paidAmount: paidAmountStr,
      status: 'Posted' as const,
      vehicleRef: input.vehicleRef ?? null,
      lotRef: input.lotRef ?? null,
      notes: input.notes ?? null,
      postedAt: new Date(),
    };

    const saved =
      existingPurchaseId === null
        ? await txPurchasesRepo.createHeaderAndDeductions(
            { ...postedData, purchaseNo, createdByUserId: actor.userId },
            deductionData,
          )
        : await txPurchasesRepo.replaceDraftHeaderAndDeductions(
            existingPurchaseId,
            postedData,
            deductionData,
          );

    // Update Commodity stock & weighted average Mann cost
    const addedMann = convertKgToMann(netWtDec, commodity.kgPerMann);
    const addedMannStr = toDbMann(addedMann);
    const effectiveMannRate = grossAmountDec.div(addedMann);
    const nextAvgMannRate = toDbMoney(
      calculateWeightedAverageCost(
        commodity.availMann,
        commodity.avgRatePerMann,
        addedMann,
        effectiveMannRate,
      ),
    );
    const nextAvailMann = toDbMann(parseDecimal(commodity.availMann).plus(addedMann));

    await txCommoditiesRepo.updateStockAndAvgRate(
      commodity.id,
      nextAvailMann,
      nextAvgMannRate,
    );

    const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
    await txCommoditiesRepo.createMovement({
      movementNo: movNo,
      commodityId: commodity.id,
      commodityCode: commodity.code,
      movementDate: purchaseDate,
      referenceNo: purchaseNo,
      type: 'Aarat Purchase',
      partyOrDescription: `${farmer.name} (${netWtStr} kg net)`,
      qtyChangeMann: addedMannStr,
      balanceAfterMann: nextAvailMann,
      createdByUserId: actor.userId,
    });

    // Farmer Khata credit for netPayable (reconciles directly against prior advances)
    await txFarmersRepo.createKhataEntry({
      farmerId: farmer.id,
      entryDate: purchaseDate,
      referenceNo: purchaseNo,
      entryType: 'Purchase',
      description:
        compareDecimal(advanceAdjustedStr, 0) > 0
          ? `Crop arrival ${purchaseNo} — ${commodity.name} (${addedMannStr} Mann net · PKR ${advanceAdjustedStr} prior advance settled)`
          : `Crop arrival ${purchaseNo} — ${commodity.name} (${addedMannStr} Mann net)`,
      deductions: totalDeductionsStr,
      debit: '0.00',
      credit: netPayableStr,
      runningBalance: '0.00',
      method: null,
      recordedByName: actor.userName,
    });

    if (compareDecimal(paidAmountStr, 0) > 0) {
      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.paymentReference || paymentNo;

      await txFarmersRepo.createPayment({
        paymentNo,
        farmerId: farmer.id,
        purchaseId: saved.header.id,
        paymentDate: purchaseDate,
        amount: paidAmountStr,
        method: input.paymentMethod,
        reference: ref,
        notes: `Initial payment for ${purchaseNo}`,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      await txFarmersRepo.createKhataEntry({
        farmerId: farmer.id,
        entryDate: purchaseDate,
        referenceNo: ref,
        entryType: 'Payment',
        description: `Payout against ${purchaseNo} via ${input.paymentMethod}`,
        deductions: '0.00',
        debit: paidAmountStr,
        credit: '0.00',
        runningBalance: '0.00',
        method: input.paymentMethod,
        recordedByName: actor.userName,
      });
    }

    const finalPayable = await txFarmersRepo.resequenceKhataBalances(farmer.id);
    await txFarmersRepo.updatePayableAndLastPurchase(
      farmer.id,
      finalPayable,
      new Date(`${purchaseDate}T12:00:00Z`),
    );

    const payments = await txPurchasesRepo.listPaymentsByPurchaseId(saved.header.id);
    return toAaratPurchaseDto(saved.header, saved.deductions, payments);
  }

  async makePayment(
    idOrNo: string,
    input: AaratPurchasePaymentInput,
    actor: { userId: string; userName: string },
  ): Promise<AaratPurchaseDto> {
    const amountStr = toDbMoney(input.amount, 'amount');

    return this.repo.withTransaction(async (tx, txRepo) => {
      const header = await txRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Aarat purchase not found.');
      }
      if (header.status !== 'Posted') {
        throw new ConflictError(
          `Payments can only be recorded for Posted purchases (current: ${header.status}).`,
        );
      }

      const remaining = subMoney(
        subMoney(header.netPayable, header.advanceAdjusted),
        header.paidAmount,
      );
      if (compareDecimal(amountStr, remaining) > 0) {
        throw new ConflictError(
          `Payment of PKR ${amountStr} exceeds remaining payable after advance settlement of PKR ${toDbMoney(remaining)}.`,
        );
      }

      const txFarmersRepo = new DrizzleFarmersRepository(tx);
      const farmer = await txFarmersRepo.findByIdForUpdate(header.farmerId);
      if (!farmer) {
        throw new NotFoundError('Farmer not found.');
      }
      if (parseDecimal(farmer.currentPayable).lt(parseDecimal(amountStr))) {
        throw new ConflictError('Payment exceeds farmer payable balance.');
      }

      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.reference || paymentNo;

      await txFarmersRepo.createPayment({
        paymentNo,
        farmerId: farmer.id,
        purchaseId: header.id,
        paymentDate: input.date,
        amount: amountStr,
        method: input.method,
        reference: ref,
        notes: input.notes ?? null,
        recordedByUserId: actor.userId,
        recordedByName: actor.userName,
      });

      const nextPaid = toDbMoney(addMoney(header.paidAmount, amountStr));
      const updatedHeader = await txRepo.updatePaidAmount(header.id, nextPaid);

      await txFarmersRepo.createKhataEntry({
        farmerId: farmer.id,
        entryDate: input.date,
        referenceNo: ref,
        entryType: 'Payment',
        description: `Payout against ${header.purchaseNo} via ${input.method}`,
        deductions: '0.00',
        debit: amountStr,
        credit: '0.00',
        runningBalance: '0.00',
        method: input.method,
        recordedByName: actor.userName,
      });

      const nextPayable = await txFarmersRepo.resequenceKhataBalances(farmer.id);
      await txFarmersRepo.updatePayableAndLastPurchase(
        farmer.id,
        nextPayable,
        new Date(`${input.date}T12:00:00Z`),
      );

      const [deductions, payments] = await Promise.all([
        txRepo.listDeductionsByPurchaseId(header.id),
        txRepo.listPaymentsByPurchaseId(header.id),
      ]);
      return toAaratPurchaseDto(updatedHeader, deductions, payments);
    });
  }

  async reverse(
    idOrNo: string,
    reason: string,
    actor: { userId: string; userName: string },
  ): Promise<AaratPurchaseDto> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const header = await txRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Aarat purchase not found.');
      }
      if (header.status !== 'Posted') {
        throw new ConflictError(`Only Posted Aarat purchases can be reversed (current: ${header.status}).`);
      }

      const txFarmersRepo = new DrizzleFarmersRepository(tx);
      const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

      const farmer = await txFarmersRepo.findByIdForUpdate(header.farmerId);
      if (!farmer) {
        throw new NotFoundError('Farmer not found.');
      }

      const commodity = await txCommoditiesRepo.findByIdForUpdate(header.commodityId);
      if (!commodity) {
        throw new NotFoundError('Commodity not found.');
      }

      const addedMann = convertKgToMann(header.netWeightKg, header.kgPerMann);
      if (parseDecimal(commodity.availMann).lt(addedMann)) {
        throw new ConflictError(
          `Cannot reverse ${header.purchaseNo}: commodity stock for ${commodity.code} has already been sold or adjusted.`,
        );
      }

      const unpaid = subMoney(header.netPayable, header.paidAmount);

      const nextAvailMann = toDbMann(parseDecimal(commodity.availMann).minus(addedMann));
      await txCommoditiesRepo.updateStockAndAvgRate(
        commodity.id,
        nextAvailMann,
        commodity.avgRatePerMann,
      );

      const todayIso = toIsoDate(new Date());
      const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
      await txCommoditiesRepo.createMovement({
        movementNo: movNo,
        commodityId: commodity.id,
        commodityCode: commodity.code,
        movementDate: todayIso,
        referenceNo: header.purchaseNo,
        type: 'Reversal',
        partyOrDescription: `Reversal of ${header.purchaseNo}: ${reason}`,
        qtyChangeMann: toDbMann(addedMann.neg()),
        balanceAfterMann: nextAvailMann,
        createdByUserId: actor.userId,
      });

      if (compareDecimal(unpaid, 0) > 0) {
        const unpaidStr = toDbMoney(unpaid);
        await txFarmersRepo.createKhataEntry({
          farmerId: farmer.id,
          entryDate: todayIso,
          referenceNo: header.purchaseNo,
          entryType: 'Reversal',
          description: `Reversal of crop arrival ${header.purchaseNo}: ${reason}`,
          deductions: '0.00',
          debit: unpaidStr,
          credit: '0.00',
          runningBalance: '0.00',
          method: null,
          recordedByName: actor.userName,
        });
        const nextPayable = await txFarmersRepo.resequenceKhataBalances(farmer.id);
        await txFarmersRepo.updatePayableAndLastPurchase(farmer.id, nextPayable, new Date());
      }

      const reversedHeader = await txRepo.markReversed(header.id, reason, new Date());
      const [deductions, payments] = await Promise.all([
        txRepo.listDeductionsByPurchaseId(header.id),
        txRepo.listPaymentsByPurchaseId(header.id),
      ]);
      return toAaratPurchaseDto(reversedHeader, deductions, payments);
    });
  }

  async deleteAaratPurchase(
    idOrNo: string,
    actor: { userId: string; userName: string },
  ): Promise<{ deletedId: string }> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const header = await txRepo.findByIdOrNoForUpdate(idOrNo);
      if (!header) {
        throw new NotFoundError('Aarat purchase not found.');
      }

      if (header.status === 'Draft') {
        await txRepo.deleteById(header.id);
        return { deletedId: header.purchaseNo };
      }

      const txFarmersRepo = new DrizzleFarmersRepository(tx);
      const txCommoditiesRepo = new DrizzleCommoditiesRepository(tx);

      const farmer = await txFarmersRepo.findByIdForUpdate(header.farmerId);
      if (!farmer) {
        throw new NotFoundError('Farmer not found.');
      }
      const commodity = await txCommoditiesRepo.findByIdForUpdate(header.commodityId);
      if (!commodity) {
        throw new NotFoundError('Commodity not found.');
      }

      if (header.status === 'Posted') {
        const addedMann = convertKgToMann(header.netWeightKg, header.kgPerMann);
        if (parseDecimal(commodity.availMann).lt(addedMann)) {
          throw new ConflictError(
            `Cannot delete ${header.purchaseNo}: commodity stock for ${commodity.code} has already been sold or adjusted.`,
          );
        }

        const nextAvailMann = toDbMann(parseDecimal(commodity.availMann).minus(addedMann));
        const removedRate = addedMann.gt(0) ? parseDecimal(header.grossAmount).div(addedMann) : parseDecimal(0);
        const nextAvgRate = toDbMoney(
          revertWeightedAverageCost(commodity.availMann, commodity.avgRatePerMann, addedMann, removedRate),
        );
        await txCommoditiesRepo.updateStockAndAvgRate(commodity.id, nextAvailMann, nextAvgRate);
      }

      const deletedPayRefs = await txFarmersRepo.deletePaymentsByPurchaseId(header.id);
      const removedMovements = await txCommoditiesRepo.tryDeleteMovementsByReference(
        [commodity.id],
        header.purchaseNo,
      );
      if (!removedMovements && header.status === 'Posted') {
        const refreshedCmd = await txCommoditiesRepo.findByIdForUpdate(commodity.id);
        const addedMann = convertKgToMann(header.netWeightKg, header.kgPerMann);
        const movNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
        await txCommoditiesRepo.createMovement({
          movementNo: movNo,
          commodityId: commodity.id,
          commodityCode: commodity.code,
          movementDate: toIsoDate(new Date()),
          referenceNo: header.purchaseNo,
          type: 'Reversal',
          partyOrDescription: `Deleted Aarat purchase ${header.purchaseNo}`,
          qtyChangeMann: toDbMann(addedMann.neg()),
          balanceAfterMann: refreshedCmd?.availMann ?? '0.0000',
          createdByUserId: actor.userId,
        });
      }

      await txFarmersRepo.deleteKhataEntriesForDocument(
        farmer.id,
        header.purchaseNo,
        deletedPayRefs,
      );
      const finalBal = await txFarmersRepo.resequenceKhataBalances(farmer.id);
      await txFarmersRepo.updatePayableAndLastPurchase(farmer.id, finalBal, new Date());
      await txRepo.deleteById(header.id);

      return { deletedId: header.purchaseNo };
    });
  }
}

export const defaultAaratPurchasesService = new AaratPurchasesService();
