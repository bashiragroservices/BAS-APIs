import { ConflictError, NotFoundError } from '../../../core/errors/AppError.js';
import {
  addMoney,
  compareDecimal,
  parseDecimal,
  subMoney,
  toDbMoney,
  toMoneyNumber,
} from '../../../shared/money/money.js';
import { DrizzleAaratPurchasesRepository } from '../purchases/aaratPurchases.repository.js';
import { nextDocumentSequence } from '../../../shared/numbering/sequence.js';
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
  UpdateFarmerInput,
} from './farmers.schema.js';
import type { FarmerDto, StoredFarmer } from './farmers.types.js';

export function toFarmerDto(row: StoredFarmer): FarmerDto {
  const effectiveDate = row.lastPurchaseDate ?? row.createdAt;
  const isoDate = toIsoDate(effectiveDate);
  return {
    code: row.code,
    initials: row.initials,
    name: row.name,
    ...(row.fatherName ? { fatherName: row.fatherName } : {}),
    ...(row.cnic ? { cnic: row.cnic } : {}),
    phone: row.phone,
    village: row.village,
    ...(row.tehsil ? { tehsil: row.tehsil } : {}),
    openingBalance: toMoneyNumber(row.openingBalance),
    currentPayable: toMoneyNumber(row.currentPayable),
    lastPurchase: formatDisplayDate(isoDate),
    isoDate,
    status: row.status,
    ...(row.notes ? { notes: row.notes } : {}),
  };
}

export class FarmersService {
  private readonly repo: DrizzleFarmersRepository;

  constructor(repo: DrizzleFarmersRepository = defaultFarmersRepository) {
    this.repo = repo;
  }

  async list(options?: { search?: string | undefined; limit?: number; offset?: number }): Promise<FarmerDto[]> {
    const rows = await this.repo.list(options);
    return rows.map(toFarmerDto);
  }

  async getByCode(code: string): Promise<FarmerDto> {
    const found = await this.repo.findByCodeOrName(code);
    if (!found) {
      throw new NotFoundError('Farmer not found.');
    }
    return toFarmerDto(found);
  }

  async create(input: CreateFarmerInput, recordedByName: string): Promise<FarmerDto> {
    return this.repo.withTransaction(async (tx, txRepo) => {
      const code = input.code?.trim().toUpperCase() || (await nextDocumentSequence(tx, 'FRM', { padLength: 3 }));
      const openingStr = toDbMoney(input.openingBalance, 'openingBalance');
      const now = new Date();
      const hasOpening = compareDecimal(openingStr, 0) > 0;
      const openingDate = input.openingDate ?? toIsoDate(now);
      const openingTs = new Date(`${openingDate}T12:00:00Z`);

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
        currentPayable: openingStr,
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
          description: 'Opening farmer payable balance',
          deductions: '0.00',
          debit: '0.00',
          credit: openingStr,
          runningBalance: openingStr,
          method: null,
          recordedByName,
        });
      }

      return toFarmerDto(created);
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
        const deltaOpen = subMoney(nextOpenStr, existing.openingBalance);
        if (!deltaOpen.isZero()) {
          const nextCurPayable = addMoney(existing.currentPayable, deltaOpen);
          if (nextCurPayable.lt(0)) {
            throw new ConflictError(
              'Cannot reduce opening balance below settled payments (current payable would become negative).',
            );
          }
          updated = await txRepo.updateOpeningBalance(
            existing.id,
            nextOpenStr,
            toDbMoney(nextCurPayable),
            actorName,
          );
        }
      }

      return toFarmerDto(updated);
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

      if (compareDecimal(amountStr, farmer.currentPayable) > 0) {
        throw new ConflictError(
          `Payment of PKR ${amountStr} exceeds farmer payable balance of PKR ${farmer.currentPayable}.`,
        );
      }

      const unpaidAaratPurchases = await txRepo.sumPostedUnpaidPurchases(farmer.id);
      const unbilledOpening = subMoney(farmer.currentPayable, unpaidAaratPurchases);
      if (unbilledOpening.lte(0)) {
        throw new ConflictError(
          'Farmer payments against Aarat purchases must be recorded in the Aarat Purchases module so purchase bills update automatically.',
        );
      }
      if (compareDecimal(amountStr, unbilledOpening) > 0) {
        throw new ConflictError(
          `Only PKR ${toDbMoney(unbilledOpening)} of brought-forward opening balance can be settled directly. Pay the remaining PKR ${unpaidAaratPurchases} in the Aarat Purchases module.`,
        );
      }

      const nextBalance = toDbMoney(subMoney(farmer.currentPayable, amountStr));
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
        runningBalance: nextBalance,
        method: input.method,
        recordedByName: actor.userName,
      });

      const updated = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        nextBalance,
        new Date(`${input.date}T12:00:00Z`),
      );

      return toFarmerDto(updated);
    });
  }

  async getLedger(code: string): Promise<KhataLedgerEntryDto[]> {
    const farmer = await this.repo.findByCodeOrName(code);
    if (!farmer) {
      throw new NotFoundError('Farmer not found.');
    }
    return this.repo.listLedgerEntries(farmer.id, farmer.code);
  }

  async deleteFarmer(code: string): Promise<{ deletedCode: string }> {
    return this.repo.withTransaction(async (_tx, txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(code);
      if (!existing) throw new NotFoundError('Farmer not found.');

      const hasRefs = await txRepo.hasTransactionReferences(existing.id);
      if (hasRefs) {
        throw new ConflictError(
          `Cannot delete farmer ${existing.code} because Aarat purchases or payments exist. Delete those entries first or set status to Inactive.`,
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
        if (nextPaid.lt(0) || nextPaid.gt(parseDecimal(purchase.netPayable))) {
          throw new ConflictError(
            `Updated payment exceeds purchase net payable (PKR ${purchase.netPayable}).`,
          );
        }
        await purchasesRepo.updatePaidAmount(purchase.id, toDbMoney(nextPaid));
      }

      const nextPayable = subMoney(farmer.currentPayable, delta);
      if (nextPayable.lt(0)) {
        throw new ConflictError('Updated payment exceeds current farmer payable balance.');
      }

      await txRepo.updatePaymentRecord(payment.id, farmer.id, payment, {
        amount: nextAmountStr,
        date: input.date,
        method: input.method,
        reference: input.reference || payment.paymentNo,
        notes: input.notes ?? null,
      });

      const updated = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        toDbMoney(nextPayable),
        new Date(`${input.date}T12:00:00Z`),
      );
      return toFarmerDto(updated);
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

      const nextPayable = addMoney(farmer.currentPayable, payment.amount);
      await txRepo.deletePaymentRecord(farmer.id, payment);
      const updated = await txRepo.updatePayableAndLastPurchase(
        farmer.id,
        toDbMoney(nextPayable),
        new Date(),
      );
      return toFarmerDto(updated);
    });
  }
}

export const defaultFarmersService = new FarmersService();
