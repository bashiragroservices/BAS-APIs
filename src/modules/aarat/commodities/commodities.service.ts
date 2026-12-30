import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors/AppError.js';
import {
  calculateWeightedAverageCost,
  compareDecimal,
  parseDecimal,
  toDbMann,
  toDbMoney,
  toDbWeight,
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
import { toIsoDate } from '../../../shared/types/common.js';
import {
  defaultCommoditiesRepository,
  DrizzleCommoditiesRepository,
} from './commodities.repository.js';
import type {
  AddCommodityOpeningStockInput,
  AdjustCommodityInput,
  SaveCommodityInput,
  UpdateCommodityAdjustmentInput,
} from './commodities.schema.js';
import type {
  CommodityDto,
  CommodityListSummary,
  CommodityMovementDto,
  CommodityMovementSummary,
  StoredCommodity,
} from './commodities.types.js';

export function toCommodityDto(
  row: StoredCommodity,
  opening?: { openingMann: number; openingDate?: string },
): CommodityDto {
  return {
    code: row.code,
    name: row.name,
    variety: row.variety,
    category: row.category,
    kgPerMann: toQtyNumber(row.kgPerMann),
    availMann: toMannNumber(row.availMann),
    openingMann: opening?.openingMann ?? 0,
    ...(opening?.openingDate ? { openingDate: opening.openingDate } : {}),
    minAlertMann: toMannNumber(row.minAlertMann),
    avgRatePerMann: toMoneyNumber(row.avgRatePerMann),
    refSaleRatePerMann: toMoneyNumber(row.refSaleRatePerMann),
    ...(row.description ? { description: row.description } : {}),
    status: row.status,
  };
}

export class CommoditiesService {
  private readonly repo: DrizzleCommoditiesRepository;

  constructor(repo: DrizzleCommoditiesRepository = defaultCommoditiesRepository) {
    this.repo = repo;
  }

  async list(options?: {
    search?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<CommodityDto[]> {
    const rows = await this.repo.list(options);
    const openingMap = await this.repo.getOpeningSummaryByCommodityIds(rows.map((r) => r.id));
    return rows.map((r) => toCommodityDto(r, openingMap.get(r.id)));
  }

  async listPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    category?: string | undefined;
    status?: string | undefined;
    sortBy?: 'default' | 'name-asc' | 'stock-asc' | 'value-desc' | undefined;
  }): Promise<PaginatedResult<CommodityDto, CommodityListSummary>> {
    const allRows = await this.repo.list();
    const openingMap = await this.repo.getOpeningSummaryByCommodityIds(allRows.map((r) => r.id));
    const commodities = allRows.map((r) => toCommodityDto(r, openingMap.get(r.id)));

    const getStatus = (c: CommodityDto) => {
      if (c.availMann <= 0) return 'Out of Stock';
      if (c.availMann < c.minAlertMann) return 'Low Stock';
      return 'In Stock';
    };

    const summary: CommodityListSummary = {
      count: commodities.length,
      totalVal: commodities.reduce((s, c) => s + c.availMann * c.avgRatePerMann, 0),
      totalMann: commodities.reduce((s, c) => s + c.availMann, 0),
      lowCount: commodities.filter((c) => getStatus(c) !== 'In Stock').length,
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const cat = options.category ?? 'all';
    const st = options.status ?? 'all';

    let filtered = commodities.filter((c) => {
      const okQ =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.variety.toLowerCase().includes(q);
      const okCat = cat === 'all' || c.category === cat;
      const okSt = st === 'all' || getStatus(c) === st;
      return okQ && okCat && okSt;
    });

    if (options.sortBy === 'name-asc') {
      filtered = [...filtered].sort((a, b) => a.name.localeCompare(b.name));
    } else if (options.sortBy === 'stock-asc') {
      filtered = [...filtered].sort((a, b) => a.availMann - b.availMann);
    } else if (options.sortBy === 'value-desc') {
      filtered = [...filtered].sort(
        (a, b) => b.availMann * b.avgRatePerMann - a.availMann * a.avgRatePerMann,
      );
    }

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async getByCode(code: string): Promise<CommodityDto> {
    const found = await this.repo.findByCode(code);
    if (!found) {
      throw new NotFoundError('Commodity not found.');
    }
    const openingMap = await this.repo.getOpeningSummaryByCommodityIds([found.id]);
    return toCommodityDto(found, openingMap.get(found.id));
  }

  async listMovements(options?: {
    commodityCode?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<CommodityMovementDto[]> {
    return this.repo.listMovements(options);
  }

  async listMovementsPaginated(options: {
    commodityCode?: string | undefined;
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    type?: string | undefined;
    date?: string | undefined;
  }): Promise<PaginatedResult<CommodityMovementDto, CommodityMovementSummary>> {
    const movements = await this.repo.listMovements({ commodityCode: options.commodityCode });
    const monthSet = new Set<string>();
    movements.forEach((m) => {
      const parts = m.date.trim().split(/\s+/);
      if (parts.length === 3) monthSet.add(`${parts[1]} ${parts[2]}`);
    });

    const summary: CommodityMovementSummary = {
      openTotal: movements
        .filter((m) => m.type === 'Opening')
        .reduce((s, m) => s + m.qtyChangeMann, 0),
      inTotal: movements
        .filter((m) => m.type === 'Aarat Purchase')
        .reduce((s, m) => s + m.qtyChangeMann, 0),
      outTotal: Math.abs(
        movements
          .filter((m) => m.type === 'Aarat Sale')
          .reduce((s, m) => s + m.qtyChangeMann, 0),
      ),
      adjTotal: movements
        .filter((m) => m.type === 'Adjustment')
        .reduce((s, m) => s + m.qtyChangeMann, 0),
      months: Array.from(monthSet),
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const typeFilter = options.type ?? 'all';
    const dateFilter = options.date ?? 'all';

    const filtered = movements.filter((m) => {
      const okQ =
        !q ||
        m.reference.toLowerCase().includes(q) ||
        m.partyOrDescription.toLowerCase().includes(q);
      const okType =
        typeFilter === 'all' ||
        (typeFilter === 'Purchase'
          ? m.type === 'Aarat Purchase'
          : typeFilter === 'Sale'
            ? m.type === 'Aarat Sale'
            : typeFilter === 'Stock Adjustment'
              ? m.type === 'Adjustment'
              : m.type === typeFilter);
      const okDate =
        dateFilter === 'all' || m.date.toLowerCase().includes(dateFilter.toLowerCase());
      return okQ && okType && okDate;
    });

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async save(
    input: SaveCommodityInput,
    userId: string,
    options?: { allowInitialStock?: boolean },
  ): Promise<CommodityDto> {
    const allowInitial = options?.allowInitialStock ?? true;
    return this.repo.withTransaction(async (tx, txRepo) => {
      const normalizedCode = input.code?.trim().toUpperCase();
      const existing = normalizedCode ? await txRepo.findByCodeForUpdate(normalizedCode) : null;

      if (existing) {
        let updated = await txRepo.updateMetadata(existing.id, {
          name: input.name,
          variety: input.variety,
          category: input.category,
          kgPerMann: toDbWeight(input.kgPerMann, 'kgPerMann'),
          minAlertMann: toDbMann(input.minAlertMann, 'minAlertMann'),
          avgRatePerMann: toDbMoney(input.avgRatePerMann, 'avgRatePerMann'),
          refSaleRatePerMann: toDbMoney(input.refSaleRatePerMann, 'refSaleRatePerMann'),
          description: input.description ?? null,
          status: input.status,
        });

        const existingOpenMovs = await txRepo.findOpeningMovementsByCommodity(existing.id);
        let oldOpeningDec = parseDecimal(0);
        for (const m of existingOpenMovs) {
          oldOpeningDec = oldOpeningDec.plus(parseDecimal(m.qtyChangeMann));
        }
        let effectiveOpeningMann = toMannNumber(oldOpeningDec);
        let effectiveOpeningDate = existingOpenMovs[0]?.movementDate;

        if (input.openingMann !== undefined) {
          const nextOpeningDec = parseDecimal(input.openingMann, 'openingMann');
          const nextOpeningStr = toDbMann(nextOpeningDec);
          const delta = nextOpeningDec.minus(oldOpeningDec);
          const openingDate =
            input.openingDate ?? existingOpenMovs[0]?.movementDate ?? toIsoDate(new Date());

          if (!delta.isZero()) {
            const nextAvail = parseDecimal(existing.availMann).plus(delta);
            if (nextAvail.lt(0)) {
              throw new ConflictError(
                `Cannot reduce opening stock for ${existing.code} to ${nextOpeningStr} Mann: ${existing.availMann} Mann currently available.`,
              );
            }
            updated = await txRepo.updateStockAndAvgRate(
              existing.id,
              toDbMann(nextAvail),
              updated.avgRatePerMann,
            );
          }

          if (nextOpeningDec.isZero()) {
            if (existingOpenMovs.length > 0) {
              await txRepo.deleteOpeningMovementsByCommodity(existing.id);
            }
            effectiveOpeningMann = 0;
            effectiveOpeningDate = undefined;
          } else if (existingOpenMovs.length > 0) {
            const primary = existingOpenMovs[0]!;
            for (const extra of existingOpenMovs.slice(1)) {
              await txRepo.deleteAdjustmentMovement(extra.id, existing.id);
            }
            if (
              !delta.isZero() ||
              (input.openingDate && input.openingDate !== primary.movementDate)
            ) {
              await txRepo.updateMovementById(primary.id, existing.id, {
                qtyChangeMann: nextOpeningStr,
                movementDate: openingDate,
              });
            }
            effectiveOpeningMann = toMannNumber(nextOpeningStr);
            effectiveOpeningDate = openingDate;
          } else {
            const movementNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
            await txRepo.createMovement({
              movementNo,
              commodityId: existing.id,
              commodityCode: existing.code,
              movementDate: openingDate,
              referenceNo: existing.code,
              type: 'Opening',
              partyOrDescription: 'Opening commodity stock balance',
              qtyChangeMann: nextOpeningStr,
              balanceAfterMann: updated.availMann,
              createdByUserId: userId,
            });
            await txRepo.resequenceMovements(existing.id);
            effectiveOpeningMann = toMannNumber(nextOpeningStr);
            effectiveOpeningDate = openingDate;
          }
        }

        return toCommodityDto(updated, {
          openingMann: effectiveOpeningMann,
          ...(effectiveOpeningDate ? { openingDate: effectiveOpeningDate } : {}),
        });
      }

      const code =
        normalizedCode && normalizedCode !== 'AUTO'
          ? normalizedCode
          : await nextDocumentSequence(tx, 'CMD', { padLength: 3, startValue: 101 });

      const rawOpening = input.openingMann ?? input.availMann ?? 0;
      const availMannStr = allowInitial ? toDbMann(rawOpening, 'openingMann') : '0.0000';
      const openingDate = input.openingDate ?? toIsoDate(new Date());
      const created = await txRepo.create({
        code,
        name: input.name,
        variety: input.variety,
        category: input.category,
        kgPerMann: toDbWeight(input.kgPerMann, 'kgPerMann'),
        availMann: availMannStr,
        minAlertMann: toDbMann(input.minAlertMann, 'minAlertMann'),
        avgRatePerMann: toDbMoney(input.avgRatePerMann, 'avgRatePerMann'),
        refSaleRatePerMann: toDbMoney(input.refSaleRatePerMann, 'refSaleRatePerMann'),
        description: input.description ?? null,
        status: input.status,
      });

      if (compareDecimal(availMannStr, 0) > 0) {
        const movementNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
        await txRepo.createMovement({
          movementNo,
          commodityId: created.id,
          commodityCode: created.code,
          movementDate: openingDate,
          referenceNo: created.code,
          type: 'Opening',
          partyOrDescription: 'Opening commodity stock balance',
          qtyChangeMann: availMannStr,
          balanceAfterMann: availMannStr,
          createdByUserId: userId,
        });
      }

      return toCommodityDto(created, {
        openingMann: toMannNumber(availMannStr),
        ...(compareDecimal(availMannStr, 0) > 0 ? { openingDate } : {}),
      });
    });
  }

  async recordOpeningStock(
    code: string,
    input: AddCommodityOpeningStockInput,
    userId: string,
  ): Promise<CommodityDto> {
    const qtyDec = parseDecimal(input.qtyMann, 'qtyMann');
    if (qtyDec.lte(0)) {
      throw new ValidationError('Opening quantity (Mann) must be greater than zero.');
    }

    return this.repo.withTransaction(async (tx, txRepo) => {
      const commodity = await txRepo.findByCodeForUpdate(code);
      if (!commodity) {
        throw new NotFoundError('Commodity not found.');
      }

      const nextMann = parseDecimal(commodity.availMann, 'availMann').plus(qtyDec);
      const nextMannStr = toDbMann(nextMann);

      let nextAvgRate = commodity.avgRatePerMann;
      if (input.ratePerMann !== undefined && input.ratePerMann > 0) {
        nextAvgRate = toDbMoney(
          calculateWeightedAverageCost(
            commodity.availMann,
            commodity.avgRatePerMann,
            qtyDec,
            input.ratePerMann,
          ),
        );
      }

      const updated = await txRepo.updateStockAndAvgRate(
        commodity.id,
        nextMannStr,
        nextAvgRate,
      );

      const movementNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
      await txRepo.createMovement({
        movementNo,
        commodityId: commodity.id,
        commodityCode: commodity.code,
        movementDate: input.date,
        referenceNo: commodity.code,
        type: 'Opening',
        partyOrDescription: input.notes?.trim() || 'Opening commodity stock balance',
        qtyChangeMann: toDbMann(qtyDec),
        balanceAfterMann: nextMannStr,
        createdByUserId: userId,
      });
      await txRepo.resequenceMovements(commodity.id);

      const openingMap = await txRepo.getOpeningSummaryByCommodityIds([commodity.id]);
      return toCommodityDto(updated, openingMap.get(commodity.id));
    });
  }

  async adjustStock(
    code: string,
    input: AdjustCommodityInput,
    userId: string,
  ): Promise<CommodityDto> {
    const qtyDec = parseDecimal(input.qtyMann, 'qtyMann');

    return this.repo.withTransaction(async (tx, txRepo) => {
      const commodity = await txRepo.findByCodeForUpdate(code);
      if (!commodity) {
        throw new NotFoundError('Commodity not found.');
      }

      const currentMann = parseDecimal(commodity.availMann, 'availMann');
      if (qtyDec.lte(0)) {
        throw new ValidationError('Quantity reduced must be greater than zero.');
      }

      const nextMann = currentMann.minus(qtyDec);
      const delta = qtyDec.neg();

      if (nextMann.lt(0)) {
        throw new ConflictError(
          `Insufficient stock for commodity ${commodity.code}. Available: ${commodity.availMann} Mann, attempted reduction: ${toDbMann(qtyDec)} Mann.`,
        );
      }

      const nextMannStr = toDbMann(nextMann);
      const updated = await txRepo.updateStockAndAvgRate(
        commodity.id,
        nextMannStr,
        commodity.avgRatePerMann,
      );

      if (!delta.isZero()) {
        const movementNo = await nextDocumentSequence(tx, 'CMOV', { padLength: 4 });
        await txRepo.createMovement({
          movementNo,
          commodityId: commodity.id,
          commodityCode: commodity.code,
          movementDate: toIsoDate(new Date()),
          referenceNo: movementNo,
          type: 'Adjustment',
          partyOrDescription: input.reason,
          qtyChangeMann: toDbMann(delta),
          balanceAfterMann: nextMannStr,
          createdByUserId: userId,
        });
      }

      return toCommodityDto(updated);
    });
  }

  async deleteCommodity(code: string): Promise<{ deletedCode: string }> {
    return this.repo.withTransaction(async (_tx, txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(code);
      if (!existing) {
        throw new NotFoundError('Commodity not found.');
      }

      const hasRefs = await txRepo.hasTransactionReferences(existing.id);
      if (hasRefs) {
        throw new ConflictError(
          `Cannot delete commodity ${existing.code} because Aarat purchase, sale, or stock adjustment records exist. Deactivate the commodity instead.`,
        );
      }

      await txRepo.deleteCommodityAndOpeningMovements(existing.id);
      return { deletedCode: existing.code };
    });
  }

  async updateAdjustment(
    code: string,
    movementNo: string,
    input: UpdateCommodityAdjustmentInput,
  ): Promise<CommodityDto> {
    const newQtyMann = parseDecimal(input.qtyMann, 'qtyMann');
    return this.repo.withTransaction(async (_tx, txRepo) => {
      const commodity = await txRepo.findByCodeForUpdate(code);
      if (!commodity) {
        throw new NotFoundError('Commodity not found.');
      }
      const mov = await txRepo.findMovementByNoForCommodity(commodity.id, movementNo);
      if (!mov) {
        throw new NotFoundError('Commodity movement not found.');
      }
      if (mov.type !== 'Adjustment' && mov.type !== 'Opening') {
        throw new ConflictError(
          `Only manual Adjustment or Opening Stock movements can be edited here (type: ${mov.type}). Edit the source Aarat purchase or sale instead.`,
        );
      }

      const nextChange = mov.type === 'Opening' ? newQtyMann : newQtyMann.neg();
      const nextAvail = parseDecimal(commodity.availMann)
        .minus(parseDecimal(mov.qtyChangeMann))
        .plus(nextChange);
      if (nextAvail.lt(0)) {
        throw new ConflictError(
          `Insufficient stock for ${commodity.code}. Available would drop below zero.`,
        );
      }

      const updated = await txRepo.updateStockAndAvgRate(
        commodity.id,
        toDbMann(nextAvail),
        commodity.avgRatePerMann,
      );
      await txRepo.updateAdjustmentMovement(
        mov.id,
        commodity.id,
        toDbMann(nextChange),
        input.reason,
      );
      const openingMap = await txRepo.getOpeningSummaryByCommodityIds([commodity.id]);
      return toCommodityDto(updated, openingMap.get(commodity.id));
    });
  }

  async deleteAdjustment(code: string, movementNo: string): Promise<CommodityDto> {
    return this.repo.withTransaction(async (_tx, txRepo) => {
      const commodity = await txRepo.findByCodeForUpdate(code);
      if (!commodity) {
        throw new NotFoundError('Commodity not found.');
      }
      const mov = await txRepo.findMovementByNoForCommodity(commodity.id, movementNo);
      if (!mov) {
        throw new NotFoundError('Commodity movement not found.');
      }
      if (mov.type !== 'Adjustment' && mov.type !== 'Opening') {
        throw new ConflictError(
          `Only manual Adjustment or Opening Stock movements can be deleted here (type: ${mov.type}). Delete the source Aarat purchase or sale instead.`,
        );
      }

      const nextAvail = parseDecimal(commodity.availMann).minus(parseDecimal(mov.qtyChangeMann));
      if (nextAvail.lt(0)) {
        throw new ConflictError(
          `Cannot delete ${mov.movementNo}: resulting stock for ${commodity.code} would become negative.`,
        );
      }

      const updated = await txRepo.updateStockAndAvgRate(
        commodity.id,
        toDbMann(nextAvail),
        commodity.avgRatePerMann,
      );
      await txRepo.deleteAdjustmentMovement(mov.id, commodity.id);
      const openingMap = await txRepo.getOpeningSummaryByCommodityIds([commodity.id]);
      return toCommodityDto(updated, openingMap.get(commodity.id));
    });
  }
}

export const defaultCommoditiesService = new CommoditiesService();
