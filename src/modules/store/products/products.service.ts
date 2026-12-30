import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors/AppError.js';
import {
  calculateWeightedAverageCost,
  compareDecimal,
  parseDecimal,
  toDbMoney,
  toDbQty,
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
  defaultProductsRepository,
  type ProductsRepository,
} from './products.repository.js';
import type {
  AddOpeningStockInput,
  AdjustStockInput,
  CreateProductInput,
  UpdateProductInput,
  UpdateStockAdjustmentInput,
} from './products.schema.js';
import type {
  ProductDto,
  ProductListSummary,
  StockMovementDto,
  StockMovementSummary,
  StoredProduct,
} from './products.types.js';

export function toProductDto(
  row: StoredProduct,
  opening?: { openingQty: number; openingDate?: string },
): ProductDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    brand: row.brand,
    packing: row.packing,
    unit: row.unit,
    availableQty: toQtyNumber(row.availableQty),
    openingQty: opening?.openingQty ?? 0,
    ...(opening?.openingDate ? { openingDate: opening.openingDate } : {}),
    minStock: toQtyNumber(row.minStock),
    purchasePrice: toMoneyNumber(row.purchasePrice),
    salePrice: toMoneyNumber(row.salePrice),
    status: row.status,
  };
}

export class ProductsService {
  private readonly repo: ProductsRepository;

  constructor(repo: ProductsRepository = defaultProductsRepository) {
    this.repo = repo;
  }

  async listProducts(options?: {
    search?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<ProductDto[]> {
    const rows = await this.repo.listProducts(options);
    const openingMap = await this.repo.getOpeningSummaryByProductIds(rows.map((r) => r.id));
    return rows.map((r) => toProductDto(r, openingMap.get(r.id)));
  }

  async listProductsPaginated(options: {
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    category?: string | undefined;
    status?: string | undefined;
    brand?: string | undefined;
    sortBy?: 'default' | 'name-asc' | 'stock-asc' | 'price-desc' | undefined;
  }): Promise<PaginatedResult<ProductDto, ProductListSummary>> {
    const allRows = await this.repo.listProducts();
    const openingMap = await this.repo.getOpeningSummaryByProductIds(allRows.map((r) => r.id));
    const products = allRows.map((r) => toProductDto(r, openingMap.get(r.id)));

    const getStockStatus = (p: ProductDto) => {
      if (p.availableQty <= 0) return 'Out of Stock';
      if (p.availableQty <= p.minStock) return 'Low Stock';
      return 'In Stock';
    };

    const summary: ProductListSummary = {
      count: products.length,
      totalValue: products.reduce((s, p) => s + p.availableQty * p.purchasePrice, 0),
      lowStock: products.filter((p) => getStockStatus(p) === 'Low Stock').length,
      outOfStock: products.filter((p) => getStockStatus(p) === 'Out of Stock').length,
      brands: Array.from(new Set(products.map((p) => p.brand))),
    };

    const q = (options.search ?? '').trim().toLowerCase();
    const cat = options.category ?? 'all';
    const stFilter = options.status ?? 'all';
    const brand = options.brand ?? 'all';

    let filtered = products.filter((p) => {
      const st = getStockStatus(p);
      const okQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q);
      const okCat = cat === 'all' || p.category.startsWith(cat);
      const okSt = stFilter === 'all' || st === stFilter;
      const okBr = brand === 'all' || p.brand === brand;
      return okQ && okCat && okSt && okBr;
    });

    if (options.sortBy === 'name-asc') {
      filtered = [...filtered].sort((a, b) => a.name.localeCompare(b.name));
    } else if (options.sortBy === 'stock-asc') {
      filtered = [...filtered].sort((a, b) => a.availableQty - b.availableQty);
    } else if (options.sortBy === 'price-desc') {
      filtered = [...filtered].sort((a, b) => b.salePrice - a.salePrice);
    }

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async getByCode(code: string): Promise<ProductDto> {
    const found = await this.repo.findByCode(code);
    if (!found) {
      throw new NotFoundError('Product not found.');
    }
    const openingMap = await this.repo.getOpeningSummaryByProductIds([found.id]);
    return toProductDto(found, openingMap.get(found.id));
  }

  async listMovements(options?: {
    productCode?: string | undefined;
    limit?: number | undefined;
    offset?: number | undefined;
  }): Promise<StockMovementDto[]> {
    return this.repo.listMovements(options);
  }

  async listMovementsPaginated(options: {
    productCode?: string | undefined;
    page: number;
    limit: PageSizeLimit;
    search?: string | undefined;
    type?: string | undefined;
    date?: string | undefined;
    period?: string | undefined;
  }): Promise<PaginatedResult<StockMovementDto, StockMovementSummary>> {
    const allMovements = await this.repo.listMovements({ productCode: options.productCode });
    const monthSet = new Set<string>();
    allMovements.forEach((m) => {
      const parts = m.date.trim().split(/\s+/);
      if (parts.length === 3) monthSet.add(`${parts[1]} ${parts[2]}`);
    });

    const currentMonthLabel = new Date().toLocaleDateString('en-GB', {
      month: 'short',
      year: 'numeric',
    });
    const q = (options.search ?? '').trim().toLowerCase();
    const typeFilter = options.type ?? 'all';
    const dateFilter = options.date ?? 'all';
    const periodFilter = options.period ?? 'all';

    const filtered = allMovements.filter((m) => {
      const okQ =
        !q ||
        m.reference.toLowerCase().includes(q) ||
        m.partyOrDescription.toLowerCase().includes(q);
      const okType =
        typeFilter === 'all' ||
        (typeFilter === 'Opening Stock'
          ? m.type === 'Opening'
          : typeFilter === 'Stock Adjustment'
            ? m.type === 'Adjustment'
            : m.type === typeFilter);
      const okDate =
        dateFilter === 'all' || m.date.toLowerCase().includes(dateFilter.toLowerCase());
      const okPeriod =
        periodFilter === 'all' ||
        (periodFilter === 'month' &&
          m.date.toLowerCase().includes(currentMonthLabel.toLowerCase())) ||
        periodFilter === '30d';
      return okQ && okType && okDate && okPeriod;
    });

    const totalIn = filtered.reduce((s, m) => s + m.qtyIn, 0);
    const totalOut = filtered.reduce((s, m) => s + m.qtyOut, 0);
    const summary: StockMovementSummary = {
      totalIn,
      totalOut,
      netChange: totalIn - totalOut,
      months: Array.from(monthSet),
    };

    return paginateArray(filtered, { page: options.page, limit: options.limit }, summary);
  }

  async createProduct(
    input: CreateProductInput,
    userId: string,
    options?: { allowInitialStock?: boolean },
  ): Promise<ProductDto> {
    const allowInitial = options?.allowInitialStock ?? true;
    return this.repo.withTransaction(async (txRepo) => {
      const db = txRepo.getDbExecutor();
      const rawCode = input.code?.trim().toUpperCase();
      const code =
        rawCode && rawCode !== 'AUTO'
          ? rawCode
          : await nextDocumentSequence(db, 'PRD', { padLength: 3, startValue: 101 });

      const existing = await txRepo.findByCode(code);
      if (existing) {
        throw new ConflictError(`Product code "${code}" already exists.`);
      }

      const rawOpening = input.openingQty ?? input.availableQty ?? 0;
      const initialQtyStr = allowInitial ? toDbQty(rawOpening, 'openingQty') : '0.000';
      const openingDate = input.openingDate ?? toIsoDate(new Date());
      const created = await txRepo.createProduct({
        code,
        name: input.name,
        category: input.category,
        brand: input.brand,
        packing: input.packing,
        unit: input.unit,
        availableQty: initialQtyStr,
        minStock: toDbQty(input.minStock, 'minStock'),
        purchasePrice: toDbMoney(input.purchasePrice, 'purchasePrice'),
        salePrice: toDbMoney(input.salePrice, 'salePrice'),
        status: input.status,
      });

      if (compareDecimal(initialQtyStr, 0) > 0) {
        const movementNo = await nextDocumentSequence(db, 'MOV', { padLength: 4 });
        await txRepo.createMovement({
          movementNo,
          productId: created.id,
          productCode: created.code,
          movementDate: openingDate,
          referenceNo: created.code,
          type: 'Opening',
          partyOrDescription: 'Opening product inventory balance',
          qtyIn: initialQtyStr,
          qtyOut: '0.000',
          balanceAfter: initialQtyStr,
          createdByUserId: userId,
        });
      }

      return toProductDto(created, {
        openingQty: toQtyNumber(initialQtyStr),
        ...(compareDecimal(initialQtyStr, 0) > 0 ? { openingDate } : {}),
      });
    });
  }

  async updateProduct(input: UpdateProductInput, userId?: string): Promise<ProductDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const db = txRepo.getDbExecutor();
      const existing = await txRepo.findByCodeForUpdate(input.code);
      if (!existing) {
        throw new NotFoundError('Product not found.');
      }

      let updated = await txRepo.updateMetadata(existing.id, {
        name: input.name,
        category: input.category,
        brand: input.brand,
        packing: input.packing,
        unit: input.unit,
        minStock: toDbQty(input.minStock, 'minStock'),
        purchasePrice: toDbMoney(input.purchasePrice, 'purchasePrice'),
        salePrice: toDbMoney(input.salePrice, 'salePrice'),
        status: input.status,
      });

      const existingOpenMovs = await txRepo.findOpeningMovementsByProduct(existing.id);
      let oldOpeningDec = parseDecimal(0);
      for (const m of existingOpenMovs) {
        oldOpeningDec = oldOpeningDec.plus(parseDecimal(m.qtyIn)).minus(parseDecimal(m.qtyOut));
      }

      let effectiveOpeningQty = toQtyNumber(oldOpeningDec);
      let effectiveOpeningDate = existingOpenMovs[0]?.movementDate;

      if (input.openingQty !== undefined) {
        const nextOpeningDec = parseDecimal(input.openingQty, 'openingQty');
        const nextOpeningStr = toDbQty(nextOpeningDec);
        const delta = nextOpeningDec.minus(oldOpeningDec);
        const openingDate = input.openingDate ?? existingOpenMovs[0]?.movementDate ?? toIsoDate(new Date());

        if (!delta.isZero()) {
          const nextAvailable = parseDecimal(existing.availableQty).plus(delta);
          if (nextAvailable.lt(0)) {
            throw new ConflictError(
              `Cannot reduce opening stock for ${existing.code} to ${nextOpeningStr}: ${existing.availableQty} ${existing.unit} currently available (some units were already sold or issued).`,
            );
          }
          updated = await txRepo.updateStockAndPurchasePrice(
            existing.id,
            toDbQty(nextAvailable),
            updated.purchasePrice,
          );
        }

        if (nextOpeningDec.isZero()) {
          if (existingOpenMovs.length > 0) {
            await txRepo.deleteOpeningMovementsByProduct(existing.id);
          }
          effectiveOpeningQty = 0;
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
              qtyIn: nextOpeningStr,
              qtyOut: '0.000',
              movementDate: openingDate,
            });
          }
          effectiveOpeningQty = toQtyNumber(nextOpeningStr);
          effectiveOpeningDate = openingDate;
        } else {
          const movementNo = await nextDocumentSequence(db, 'MOV', { padLength: 4 });
          await txRepo.createMovement({
            movementNo,
            productId: existing.id,
            productCode: existing.code,
            movementDate: openingDate,
            referenceNo: existing.code,
            type: 'Opening',
            partyOrDescription: 'Opening product inventory balance',
            qtyIn: nextOpeningStr,
            qtyOut: '0.000',
            balanceAfter: updated.availableQty,
            createdByUserId: userId ?? 'system',
          });
          await txRepo.resequenceMovements(existing.id);
          effectiveOpeningQty = toQtyNumber(nextOpeningStr);
          effectiveOpeningDate = openingDate;
        }
      }

      return toProductDto(updated, {
        openingQty: effectiveOpeningQty,
        ...(effectiveOpeningDate ? { openingDate: effectiveOpeningDate } : {}),
      });
    });
  }

  async recordOpeningStock(
    code: string,
    input: AddOpeningStockInput,
    userId: string,
  ): Promise<ProductDto> {
    const qtyDec = parseDecimal(input.qty, 'qty');
    if (qtyDec.lte(0)) {
      throw new ValidationError('Opening quantity must be greater than zero.');
    }

    return this.repo.withTransaction(async (txRepo) => {
      const db = txRepo.getDbExecutor();
      const product = await txRepo.findByCodeForUpdate(code);
      if (!product) {
        throw new NotFoundError('Product not found.');
      }

      const nextQtyDec = parseDecimal(product.availableQty, 'availableQty').plus(qtyDec);
      const nextQtyStr = toDbQty(nextQtyDec);

      let nextPurchasePrice = product.purchasePrice;
      if (input.unitCost !== undefined && input.unitCost > 0) {
        nextPurchasePrice = toDbMoney(
          calculateWeightedAverageCost(
            product.availableQty,
            product.purchasePrice,
            qtyDec,
            input.unitCost,
          ),
        );
      }

      const updated = await txRepo.updateStockAndPurchasePrice(
        product.id,
        nextQtyStr,
        nextPurchasePrice,
      );

      const movementNo = await nextDocumentSequence(db, 'MOV', { padLength: 4 });
      await txRepo.createMovement({
        movementNo,
        productId: product.id,
        productCode: product.code,
        movementDate: input.date,
        referenceNo: product.code,
        type: 'Opening',
        partyOrDescription: input.notes?.trim() || 'Opening product inventory balance',
        qtyIn: toDbQty(qtyDec),
        qtyOut: '0.000',
        balanceAfter: nextQtyStr,
        createdByUserId: userId,
      });
      await txRepo.resequenceMovements(product.id);

      const openingMap = await txRepo.getOpeningSummaryByProductIds([product.id]);
      return toProductDto(updated, openingMap.get(product.id));
    });
  }

  async adjustStock(
    code: string,
    input: AdjustStockInput,
    userId: string,
  ): Promise<ProductDto> {
    const qtyDec = parseDecimal(input.qty, 'qty');

    return this.repo.withTransaction(async (txRepo) => {
      const product = await txRepo.findByCodeForUpdate(code);
      if (!product) {
        throw new NotFoundError('Product not found.');
      }

      const currentQty = parseDecimal(product.availableQty, 'availableQty');
      if (qtyDec.lte(0)) {
        throw new ValidationError('Quantity reduced must be greater than zero.');
      }

      const nextQty = currentQty.minus(qtyDec);
      const qtyIn = parseDecimal(0);
      const qtyOut = qtyDec;

      if (nextQty.lt(0)) {
        throw new ConflictError(
          `Insufficient stock for ${product.code}. Available: ${product.availableQty}, attempted reduction: ${toDbQty(qtyDec)}.`,
        );
      }

      const nextQtyStr = toDbQty(nextQty);
      const updated = await txRepo.updateStockAndPurchasePrice(
        product.id,
        nextQtyStr,
        product.purchasePrice,
      );

      if (qtyIn.gt(0) || qtyOut.gt(0)) {
        const movementNo = await nextDocumentSequence(txRepo.getDbExecutor(), 'MOV', {
          padLength: 4,
        });
        await txRepo.createMovement({
          movementNo,
          productId: product.id,
          productCode: product.code,
          movementDate: toIsoDate(new Date()),
          referenceNo: movementNo,
          type: 'Adjustment',
          partyOrDescription: input.reason,
          qtyIn: toDbQty(qtyIn),
          qtyOut: toDbQty(qtyOut),
          balanceAfter: nextQtyStr,
          createdByUserId: userId,
        });
      }

      return toProductDto(updated);
    });
  }

  async toggleStatus(code: string): Promise<ProductDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(code);
      if (!existing) {
        throw new NotFoundError('Product not found.');
      }
      const nextStatus = existing.status === 'Active' ? 'Inactive' : 'Active';
      const updated = await txRepo.toggleStatus(existing.id, nextStatus);
      return toProductDto(updated);
    });
  }

  async deleteProduct(code: string): Promise<{ deletedCode: string }> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(code);
      if (!existing) {
        throw new NotFoundError('Product not found.');
      }

      const hasRefs = await txRepo.hasTransactionReferences(existing.id);
      if (hasRefs) {
        throw new ConflictError(
          `Cannot delete product ${existing.code} because purchase, sale, or stock adjustment records exist. Deactivate the product instead.`,
        );
      }

      await txRepo.deleteProductAndOpeningMovements(existing.id);
      return { deletedCode: existing.code };
    });
  }

  async updateAdjustment(
    code: string,
    movementNo: string,
    input: UpdateStockAdjustmentInput,
  ): Promise<ProductDto> {
    const newQty = parseDecimal(input.qty, 'qty');
    return this.repo.withTransaction(async (txRepo) => {
      const product = await txRepo.findByCodeForUpdate(code);
      if (!product) {
        throw new NotFoundError('Product not found.');
      }
      const mov = await txRepo.findMovementByNoForProduct(product.id, movementNo);
      if (!mov) {
        throw new NotFoundError('Stock movement not found.');
      }
      if (mov.type !== 'Adjustment' && mov.type !== 'Opening') {
        throw new ConflictError(
          `Only manual Adjustment or Opening Stock movements can be edited here (type: ${mov.type}). Edit the source purchase or sale instead.`,
        );
      }

      if (mov.type === 'Opening') {
        const oldQtyIn = parseDecimal(mov.qtyIn);
        const nextAvailable = parseDecimal(product.availableQty).minus(oldQtyIn).plus(newQty);
        if (nextAvailable.lt(0)) {
          throw new ConflictError(
            `Insufficient stock for ${product.code}. Reducing opening stock would make stock negative (${toDbQty(nextAvailable)}).`,
          );
        }
        const nextQtyStr = toDbQty(nextAvailable);
        const updated = await txRepo.updateStockAndPurchasePrice(
          product.id,
          nextQtyStr,
          product.purchasePrice,
        );
        await txRepo.updateMovementById(mov.id, product.id, {
          qtyIn: toDbQty(newQty),
          qtyOut: '0.000',
          partyOrDescription: input.reason,
        });
        const openingMap = await txRepo.getOpeningSummaryByProductIds([product.id]);
        return toProductDto(updated, openingMap.get(product.id));
      }

      const oldQtyOut = parseDecimal(mov.qtyOut);
      const nextAvailable = parseDecimal(product.availableQty).plus(oldQtyOut).minus(newQty);
      if (nextAvailable.lt(0)) {
        throw new ConflictError(
          `Insufficient stock for ${product.code}. Available including this adjustment: ${toDbQty(parseDecimal(product.availableQty).plus(oldQtyOut))}, requested: ${toDbQty(newQty)}.`,
        );
      }

      const nextQtyStr = toDbQty(nextAvailable);
      const updated = await txRepo.updateStockAndPurchasePrice(
        product.id,
        nextQtyStr,
        product.purchasePrice,
      );
      await txRepo.updateAdjustmentMovement(mov.id, product.id, toDbQty(newQty), input.reason);
      return toProductDto(updated);
    });
  }

  async deleteAdjustment(code: string, movementNo: string): Promise<ProductDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const product = await txRepo.findByCodeForUpdate(code);
      if (!product) {
        throw new NotFoundError('Product not found.');
      }
      const mov = await txRepo.findMovementByNoForProduct(product.id, movementNo);
      if (!mov) {
        throw new NotFoundError('Stock movement not found.');
      }
      if (mov.type !== 'Adjustment' && mov.type !== 'Opening') {
        throw new ConflictError(
          `Only manual Adjustment or Opening Stock movements can be deleted here (type: ${mov.type}). Delete the source purchase or sale instead.`,
        );
      }

      const nextAvailable = parseDecimal(product.availableQty)
        .plus(parseDecimal(mov.qtyOut))
        .minus(parseDecimal(mov.qtyIn));
      if (nextAvailable.lt(0)) {
        throw new ConflictError(
          `Cannot delete ${mov.movementNo}: resulting stock for ${product.code} would become negative.`,
        );
      }

      const updated = await txRepo.updateStockAndPurchasePrice(
        product.id,
        toDbQty(nextAvailable),
        product.purchasePrice,
      );
      await txRepo.deleteAdjustmentMovement(mov.id, product.id);
      const openingMap = await txRepo.getOpeningSummaryByProductIds([product.id]);
      return toProductDto(updated, openingMap.get(product.id));
    });
  }
}

export const defaultProductsService = new ProductsService();
