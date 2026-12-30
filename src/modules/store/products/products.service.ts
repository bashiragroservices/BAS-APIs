import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors/AppError.js';
import {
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

export function toProductDto(row: StoredProduct): ProductDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category,
    brand: row.brand,
    packing: row.packing,
    unit: row.unit,
    availableQty: toQtyNumber(row.availableQty),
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
    return rows.map(toProductDto);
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
    const products = allRows.map(toProductDto);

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
    return toProductDto(found);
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

      const initialQtyStr = options?.allowInitialStock
        ? toDbQty(input.availableQty, 'availableQty')
        : '0.000';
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
          movementDate: toIsoDate(new Date()),
          referenceNo: created.code,
          type: 'Opening',
          partyOrDescription: 'Opening product inventory balance',
          qtyIn: initialQtyStr,
          qtyOut: '0.000',
          balanceAfter: initialQtyStr,
          createdByUserId: userId,
        });
      }

      return toProductDto(created);
    });
  }

  async updateProduct(input: UpdateProductInput): Promise<ProductDto> {
    return this.repo.withTransaction(async (txRepo) => {
      const existing = await txRepo.findByCodeForUpdate(input.code);
      if (!existing) {
        throw new NotFoundError('Product not found.');
      }

      const updated = await txRepo.updateMetadata(existing.id, {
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

      return toProductDto(updated);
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
    const newQtyOut = parseDecimal(input.qty, 'qty');
    return this.repo.withTransaction(async (txRepo) => {
      const product = await txRepo.findByCodeForUpdate(code);
      if (!product) {
        throw new NotFoundError('Product not found.');
      }
      const mov = await txRepo.findMovementByNoForProduct(product.id, movementNo);
      if (!mov) {
        throw new NotFoundError('Stock movement not found.');
      }
      if (mov.type !== 'Adjustment') {
        throw new ConflictError(
          `Only manual Adjustment movements can be edited here (type: ${mov.type}). Edit the source purchase or sale instead.`,
        );
      }

      const oldQtyOut = parseDecimal(mov.qtyOut);
      const nextAvailable = parseDecimal(product.availableQty).plus(oldQtyOut).minus(newQtyOut);
      if (nextAvailable.lt(0)) {
        throw new ConflictError(
          `Insufficient stock for ${product.code}. Available including this adjustment: ${toDbQty(parseDecimal(product.availableQty).plus(oldQtyOut))}, requested: ${toDbQty(newQtyOut)}.`,
        );
      }

      const nextQtyStr = toDbQty(nextAvailable);
      const updated = await txRepo.updateStockAndPurchasePrice(
        product.id,
        nextQtyStr,
        product.purchasePrice,
      );
      await txRepo.updateAdjustmentMovement(mov.id, product.id, toDbQty(newQtyOut), input.reason);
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
      if (mov.type !== 'Adjustment') {
        throw new ConflictError(
          `Only manual Adjustment movements can be deleted here (type: ${mov.type}). Delete the source purchase or sale instead.`,
        );
      }

      const nextAvailable = parseDecimal(product.availableQty)
        .plus(parseDecimal(mov.qtyOut))
        .minus(parseDecimal(mov.qtyIn));
      if (nextAvailable.lt(0)) {
        throw new ConflictError(
          `Cannot delete adjustment ${mov.movementNo}: resulting stock for ${product.code} would become negative.`,
        );
      }

      const updated = await txRepo.updateStockAndPurchasePrice(
        product.id,
        toDbQty(nextAvailable),
        product.purchasePrice,
      );
      await txRepo.deleteAdjustmentMovement(mov.id, product.id);
      return toProductDto(updated);
    });
  }
}

export const defaultProductsService = new ProductsService();
