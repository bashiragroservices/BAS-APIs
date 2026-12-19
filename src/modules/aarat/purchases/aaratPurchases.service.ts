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

  async list(options?: { limit?: number; offset?: number }): Promise<AaratPurchaseDto[]> {
    const { headers, deductionsByPurchaseId, paymentsByPurchaseId } = await this.repo.list(options);
    return headers.map((h) =>
      toAaratPurchaseDto(
        h,
        deductionsByPurchaseId.get(h.id) ?? [],
        paymentsByPurchaseId.get(h.id) ?? [],
      ),
    );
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
    if (farmerChanged) {
      if (compareDecimal(existing.netPayable, oldFarmer.currentPayable) > 0) {
        throw new ConflictError(
          `Cannot reassign farmer on ${existing.purchaseNo}: original farmer payable balance is lower than the bill amount.`,
        );
      }
    } else if (!deltaPayable.isZero()) {
      const candidatePayable = addMoney(oldFarmer.currentPayable, deltaPayable);
      if (candidatePayable.lt(0)) {
        throw new ConflictError(
          `Cannot edit ${existing.purchaseNo}: resulting farmer payable balance cannot be negative.`,
        );
      }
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
      const nextOldBal = toDbMoney(subMoney(oldFarmer.currentPayable, existing.netPayable));
      await txFarmersRepo.createKhataEntry({
        farmerId: oldFarmer.id,
        entryDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        entryType: 'Reversal',
        description: `Purchase ${existing.purchaseNo} reassigned to ${newFarmer.name}`,
        deductions: '0.00',
        debit: existing.netPayable,
        credit: '0.00',
        runningBalance: nextOldBal,
        method: null,
        recordedByName: actor.userName,
      });
      await txFarmersRepo.updatePayableAndLastPurchase(oldFarmer.id, nextOldBal, txTime);

      const nextNewBal = toDbMoney(addMoney(newFarmer.currentPayable, netPayableStr));
      await txFarmersRepo.createKhataEntry({
        farmerId: newFarmer.id,
        entryDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        entryType: 'Purchase',
        description: `Aarat purchase ${existing.purchaseNo} — ${newCommodity.name} (${netWtStr} kg)`,
        deductions: totalDeductionsStr,
        debit: '0.00',
        credit: netPayableStr,
        runningBalance: nextNewBal,
        method: null,
        recordedByName: actor.userName,
      });
      await txFarmersRepo.updatePayableAndLastPurchase(newFarmer.id, nextNewBal, txTime);
    } else if (!deltaPayable.isZero()) {
      const nextBal = toDbMoney(addMoney(oldFarmer.currentPayable, deltaPayable));
      await txFarmersRepo.createKhataEntry({
        farmerId: oldFarmer.id,
        entryDate: purchaseDate,
        referenceNo: existing.purchaseNo,
        entryType: 'Adjustment',
        description: `Edited Aarat purchase ${existing.purchaseNo} (net payable ${existing.netPayable} -> ${netPayableStr})`,
        deductions: '0.00',
        debit: deltaPayable.lt(0) ? toDbMoney(deltaPayable.abs()) : '0.00',
        credit: deltaPayable.gt(0) ? toDbMoney(deltaPayable) : '0.00',
        runningBalance: nextBal,
        method: null,
        recordedByName: actor.userName,
      });
      await txFarmersRepo.updatePayableAndLastPurchase(oldFarmer.id, nextBal, txTime);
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
    const paidAmountStr = toDbMoney(input.paidAmount, 'paidAmount');
    if (compareDecimal(paidAmountStr, netPayableStr) > 0) {
      throw new ValidationError(
        `Paid amount (PKR ${paidAmountStr}) cannot exceed net payable (PKR ${netPayableStr}).`,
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

    // Farmer Khata credit for netPayable
    const balAfterBill = toDbMoney(addMoney(farmer.currentPayable, netPayableStr));
    await txFarmersRepo.createKhataEntry({
      farmerId: farmer.id,
      entryDate: purchaseDate,
      referenceNo: purchaseNo,
      entryType: 'Purchase',
      description: `Aarat purchase ${purchaseNo} — ${commodity.name} (${addedMannStr} Mann net)`,
      deductions: totalDeductionsStr,
      debit: '0.00',
      credit: netPayableStr,
      runningBalance: balAfterBill,
      method: null,
      recordedByName: actor.userName,
    });

    let finalPayable = balAfterBill;
    if (compareDecimal(paidAmountStr, 0) > 0) {
      const paymentNo = await nextDocumentSequence(tx, 'PAY', { padLength: 4 });
      const ref = input.paymentReference || paymentNo;
      finalPayable = toDbMoney(subMoney(balAfterBill, paidAmountStr));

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
        runningBalance: finalPayable,
        method: input.paymentMethod,
        recordedByName: actor.userName,
      });
    }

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

      const remaining = subMoney(header.netPayable, header.paidAmount);
      if (compareDecimal(amountStr, remaining) > 0) {
        throw new ConflictError(
          `Payment of PKR ${amountStr} exceeds remaining net payable of PKR ${toDbMoney(remaining)}.`,
        );
      }

      const txFarmersRepo = new DrizzleFarmersRepository(tx);
      const farmer = await txFarmersRepo.findByIdForUpdate(header.farmerId);
      if (!farmer) {
        throw new NotFoundError('Farmer not found.');
      }
      if (compareDecimal(amountStr, farmer.currentPayable) > 0) {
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

      const nextPayable = toDbMoney(subMoney(farmer.currentPayable, amountStr));
      await txFarmersRepo.createKhataEntry({
        farmerId: farmer.id,
        entryDate: input.date,
        referenceNo: ref,
        entryType: 'Payment',
        description: `Payout against ${header.purchaseNo} via ${input.method}`,
        deductions: '0.00',
        debit: amountStr,
        credit: '0.00',
        runningBalance: nextPayable,
        method: input.method,
        recordedByName: actor.userName,
      });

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
      if (compareDecimal(unpaid, farmer.currentPayable) > 0) {
        throw new ConflictError(
          `Cannot reverse ${header.purchaseNo}: farmer payable balance is lower than unpaid bill amount.`,
        );
      }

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
        const nextPayable = toDbMoney(subMoney(farmer.currentPayable, unpaidStr));
        await txFarmersRepo.createKhataEntry({
          farmerId: farmer.id,
          entryDate: todayIso,
          referenceNo: header.purchaseNo,
          entryType: 'Reversal',
          description: `Reversal of Aarat purchase ${header.purchaseNo}: ${reason}`,
          deductions: '0.00',
          debit: unpaidStr,
          credit: '0.00',
          runningBalance: nextPayable,
          method: null,
          recordedByName: actor.userName,
        });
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

        const unpaid = subMoney(header.netPayable, header.paidAmount);
        if (compareDecimal(unpaid, farmer.currentPayable) > 0) {
          throw new ConflictError(
            `Cannot delete ${header.purchaseNo}: farmer payable balance is lower than unpaid bill amount.`,
          );
        }

        const nextAvailMann = toDbMann(parseDecimal(commodity.availMann).minus(addedMann));
        const removedRate = addedMann.gt(0) ? parseDecimal(header.grossAmount).div(addedMann) : parseDecimal(0);
        const nextAvgRate = toDbMoney(
          revertWeightedAverageCost(commodity.availMann, commodity.avgRatePerMann, addedMann, removedRate),
        );
        await txCommoditiesRepo.updateStockAndAvgRate(commodity.id, nextAvailMann, nextAvgRate);

        const nextPayable = toDbMoney(subMoney(farmer.currentPayable, unpaid));
        await txFarmersRepo.updatePayableAndLastPurchase(farmer.id, nextPayable, new Date());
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
      await txRepo.deleteById(header.id);

      return { deletedId: header.purchaseNo };
    });
  }
}

export const defaultAaratPurchasesService = new AaratPurchasesService();
