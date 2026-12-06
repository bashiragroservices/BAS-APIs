import { sql } from 'drizzle-orm';
import { env } from '../src/config/env.js';
import { closeDatabasePool } from '../src/core/database/client.js';
import { getDb } from '../src/core/database/db.js';
import { users } from '../src/core/database/schema/index.js';
import { logger } from '../src/core/utils/logger.js';
import { defaultCommoditiesService } from '../src/modules/aarat/commodities/commodities.service.js';
import { defaultFarmersService } from '../src/modules/aarat/farmers/farmers.service.js';
import { defaultCustomersService } from '../src/modules/store/customers/customers.service.js';
import { defaultProductsService } from '../src/modules/store/products/products.service.js';
import { defaultSuppliersService } from '../src/modules/store/suppliers/suppliers.service.js';

async function main(): Promise<void> {
  if (env.nodeEnv === 'production') {
    throw new Error('seed:demo cannot be executed in NODE_ENV=production.');
  }
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL must be configured before running seed:demo.');
  }

  const db = getDb();
  const ownerRows = await db.select({ id: users.id, name: users.name }).from(users).limit(1);
  const owner = ownerRows[0];
  if (!owner) {
    throw new Error('No Owner account found. Run `npm run seed:owner` first.');
  }

  const existingSuppliers = await defaultSuppliersService.list({ limit: 1 });
  if (existingSuppliers.length === 0) {
    await defaultSuppliersService.create(
      {
        name: 'Engro Fertilizers Distributor — Okara',
        contactPerson: 'Mian Tariq',
        phone: '0300-4128901',
        address: 'Grain Market Road, Okara',
        openingBalance: 45000,
        status: 'Active',
        notes: 'Primary Urea & DAP supplier',
      },
      owner.name,
    );
    await defaultSuppliersService.create(
      {
        name: 'Syngenta Agro Chemicals',
        contactPerson: 'Zafar Iqbal',
        phone: '0321-6549812',
        address: 'GT Road, Sahiwal',
        openingBalance: 0,
        status: 'Active',
        notes: 'Crop protection & seeds',
      },
      owner.name,
    );
  }

  const existingProducts = await defaultProductsService.listProducts({ limit: 1 });
  if (existingProducts.length === 0) {
    await defaultProductsService.createProduct(
      {
        name: 'Sona Urea 50kg',
        category: 'Fertilizers',
        brand: 'Fauji Fertilizer',
        packing: '50 kg Bag',
        unit: 'Bags',
        availableQty: 120,
        minStock: 25,
        purchasePrice: 4450,
        salePrice: 4650,
        status: 'Active',
      },
      owner.id,
      { allowInitialStock: true },
    );
    await defaultProductsService.createProduct(
      {
        name: 'Engro DAP',
        category: 'Fertilizers',
        brand: 'Engro',
        packing: '50 kg Bag',
        unit: 'Bags',
        availableQty: 80,
        minStock: 20,
        purchasePrice: 11200,
        salePrice: 11650,
        status: 'Active',
      },
      owner.id,
      { allowInitialStock: true },
    );
    await defaultProductsService.createProduct(
      {
        name: 'Super Kernel Basmati Seed',
        category: 'Seeds',
        brand: 'Kissan Seeds',
        packing: '25 kg Bag',
        unit: 'Bags',
        availableQty: 15,
        minStock: 20,
        purchasePrice: 5800,
        salePrice: 6300,
        status: 'Active',
      },
      owner.id,
      { allowInitialStock: true },
    );
  }

  const existingCustomers = await defaultCustomersService.list({ limit: 1 });
  if (existingCustomers.length === 0) {
    await defaultCustomersService.create(
      {
        name: 'Chaudhary Muhammad Aslam',
        phone: '0301-7654321',
        address: 'Chak 22/GD, Okara',
        openingBalance: 32000,
        openingAaratBalance: 0,
        status: 'Active',
        notes: 'Regular Agriculture Store & Mandi buyer',
      },
      owner.name,
    );
    await defaultCustomersService.create(
      {
        name: 'Al-Madina Rice Mills',
        phone: '0333-9182736',
        address: 'Depalpur Road, Okara',
        openingBalance: 0,
        openingAaratBalance: 125000,
        status: 'Active',
        notes: 'Wholesale paddy & wheat buyer',
      },
      owner.name,
    );
  }

  const existingFarmers = await defaultFarmersService.list({ limit: 1 });
  if (existingFarmers.length === 0) {
    await defaultFarmersService.create(
      {
        name: 'Haji Boota',
        fatherName: 'Allah Ditta',
        phone: '0300-4455661',
        village: 'Chak 18/GD',
        tehsil: 'Okara',
        openingBalance: 25000,
        status: 'Active',
        notes: 'Basmati & Wheat grower',
      },
      owner.name,
    );
    await defaultFarmersService.create(
      {
        name: 'Malik Sher Muhammad',
        fatherName: 'Malik Noor',
        phone: '0345-5566778',
        village: 'Chak 41/3R',
        tehsil: 'Renala Khurd',
        openingBalance: 0,
        status: 'Active',
        notes: 'Maize & Wheat grower',
      },
      owner.name,
    );
  }

  const existingCommodities = await defaultCommoditiesService.list({ limit: 1 });
  if (existingCommodities.length === 0) {
    await defaultCommoditiesService.save(
      {
        name: 'Super Basmati Paddy',
        variety: '1509 / Super Kernel',
        category: 'Rice / Paddy',
        kgPerMann: 40,
        availMann: 240,
        minAlertMann: 50,
        avgRatePerMann: 3850,
        refSaleRatePerMann: 4100,
        description: 'Dry clean Aarat lot paddy',
        status: 'Active',
      },
      owner.id,
      { allowInitialStock: true },
    );
    await defaultCommoditiesService.save(
      {
        name: 'Wheat',
        variety: 'Faisalabad-2008',
        category: 'Grains',
        kgPerMann: 40,
        availMann: 310,
        minAlertMann: 75,
        avgRatePerMann: 3400,
        refSaleRatePerMann: 3600,
        description: 'Standard 40kg Mann mandi stock',
        status: 'Active',
      },
      owner.id,
      { allowInitialStock: true },
    );
  }

  const [{ count }] = await db
    .select({ count: sql<number>`COUNT(*)::int` })
    .from(users);
  logger.info({ ownerUsers: count }, 'Demo development seed completed cleanly.');
}

main()
  .catch((error: unknown) => {
    logger.error({ err: error }, 'Demo seed failed.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabasePool();
  });
