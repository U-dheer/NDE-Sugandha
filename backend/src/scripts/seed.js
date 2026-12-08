/**
 * Database seed script
 * Run: npm run seed  (from backend/)
 *
 * Inserts default roles and the initial admin user.
 * Safe to re-run — uses ON CONFLICT DO NOTHING.
 */

const path = require('path');
const ROOT = path.resolve(__dirname, '../../../');
// Load base .env first, then env-specific override so it takes precedence.
require('dotenv').config({ path: path.join(ROOT, '.env'), override: false });
require('dotenv').config({
  path: path.join(ROOT, `.env.${process.env.NODE_ENV || 'development'}`),
  override: false,
});
require('dotenv').config({
  path: path.resolve(__dirname, '../../', `.env.${process.env.NODE_ENV || 'development'}`),
  override: false,
});

const bcrypt  = require('bcrypt');
const { Pool } = require('pg');

const SALT_ROUNDS = 12;

const pool = new Pool({
  host:     process.env.DB_HOST,
  port:     parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME,
  user:     process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

async function seed() {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // ── Roles ────────────────────────────────────────────────────────────────
    const roles = [
      { name: 'super_admin', description: 'Platform installer — company branding and instance setup' },
      { name: 'admin',      description: 'Full system access' },
      { name: 'warehouse',  description: 'GRN, stock management, production' },
      { name: 'sales_rep',  description: 'Sales reference entry, invoicing' },
      { name: 'agent',      description: 'Loading sheets, bulk sales' },
      { name: 'accountant', description: 'Reports, PDC tracking, credit management' },
    ];

    console.log('  Seeding roles...');
    for (const role of roles) {
      await client.query(
        `INSERT INTO roles (name, description)
         VALUES ($1, $2)
         ON CONFLICT (name) DO NOTHING`,
        [role.name, role.description]
      );
    }
    console.log('  ✓ Roles ready');

    // ── Default admin user ───────────────────────────────────────────────────
    const adminPassword = process.env.ADMIN_DEFAULT_PASSWORD || 'Admin@NDE2026!';
    const passwordHash  = await bcrypt.hash(adminPassword, SALT_ROUNDS);

    const { rows: adminRole } = await client.query(
      'SELECT id FROM roles WHERE name = $1',
      ['admin']
    );

    if (adminRole.length > 0) {
      const result = await client.query(
        `INSERT INTO users (username, email, password_hash, full_name, role_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (username) DO NOTHING
         RETURNING id`,
        ['admin', 'admin@niolla.tech', passwordHash, 'System Administrator', adminRole[0].id]
      );

      if (result.rowCount > 0) {
        console.log('  ✓ Default admin created  (username: admin)');
        console.log(`    Password: ${adminPassword}`);
        console.log('    ** Change this password immediately after first login **');
      } else {
        console.log('  - Admin user already exists, skipped');
      }
    }

    // ── Super admin user (platform installer) ────────────────────────────────
    const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD;
    if (superAdminPassword) {
      const superAdminUsername = process.env.SUPER_ADMIN_USERNAME || 'superadmin';
      const superAdminHash = await bcrypt.hash(superAdminPassword, SALT_ROUNDS);
      const { rows: superAdminRole } = await client.query(
        'SELECT id FROM roles WHERE name = $1',
        ['super_admin']
      );
      if (superAdminRole.length > 0) {
        const result = await client.query(
          `INSERT INTO users (username, email, password_hash, full_name, role_id)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (username) DO NOTHING
           RETURNING id`,
          [superAdminUsername, 'superadmin@niolla.tech', superAdminHash, 'Platform Super Admin', superAdminRole[0].id]
        );
        if (result.rowCount > 0) {
          console.log(`  ✓ Super admin created  (username: ${superAdminUsername})`);
          console.log('    ** Rotate SUPER_ADMIN_PASSWORD after onboarding **');
        } else {
          console.log('  - Super admin user already exists, skipped');
        }
      }
    } else {
      console.log('  - SUPER_ADMIN_PASSWORD not set, super admin user skipped');
    }

    // ── Sample products ──────────────────────────────────────────────────────
    const products = [
      { name: 'Black Pepper (Raw)',     sku: 'RM-BPR-001', category: 'Spices',     unit: 'kg',  reorder_level: 50,  is_finished_good: false, default_selling_price: 0 },
      { name: 'Chilli Powder (Raw)',    sku: 'RM-CPR-001', category: 'Spices',     unit: 'kg',  reorder_level: 40,  is_finished_good: false, default_selling_price: 0 },
      { name: 'Turmeric (Raw)',         sku: 'RM-TUR-001', category: 'Spices',     unit: 'kg',  reorder_level: 30,  is_finished_good: false, default_selling_price: 0 },
      { name: 'Coriander Seeds (Raw)',  sku: 'RM-COR-001', category: 'Spices',     unit: 'kg',  reorder_level: 25,  is_finished_good: false, default_selling_price: 0 },
      { name: 'Cumin Seeds (Raw)',      sku: 'RM-CUM-001', category: 'Spices',     unit: 'kg',  reorder_level: 20,  is_finished_good: false, default_selling_price: 0 },
      { name: 'Dried Chilli (Raw)',     sku: 'RM-DCH-001', category: 'Dry Foods',  unit: 'kg',  reorder_level: 60,  is_finished_good: false, default_selling_price: 0 },
      { name: 'Cardamom (Raw)',         sku: 'RM-CAR-001', category: 'Spices',     unit: 'kg',  reorder_level: 10,  is_finished_good: false, default_selling_price: 0 },
      { name: 'Packaging Bag 50g',      sku: 'PKG-BAG-50', category: 'Packaging',  unit: 'pcs', reorder_level: 500, is_finished_good: false, default_selling_price: 0 },
      { name: 'Packaging Bag 100g',     sku: 'PKG-BAG-100',category: 'Packaging',  unit: 'pcs', reorder_level: 500, is_finished_good: false, default_selling_price: 0 },
      { name: 'Black Pepper Powder 50g',  sku: 'FG-BPP-050', category: 'Finished Spices', unit: 'pcs', reorder_level: 100, is_finished_good: true, default_selling_price: 120 },
      { name: 'Black Pepper Powder 100g', sku: 'FG-BPP-100', category: 'Finished Spices', unit: 'pcs', reorder_level: 100, is_finished_good: true, default_selling_price: 220 },
      { name: 'Chilli Powder 50g',        sku: 'FG-CPP-050', category: 'Finished Spices', unit: 'pcs', reorder_level: 100, is_finished_good: true, default_selling_price: 95 },
      { name: 'Chilli Powder 100g',       sku: 'FG-CPP-100', category: 'Finished Spices', unit: 'pcs', reorder_level: 100, is_finished_good: true, default_selling_price: 180 },
      { name: 'Turmeric Powder 50g',      sku: 'FG-TUP-050', category: 'Finished Spices', unit: 'pcs', reorder_level: 80,  is_finished_good: true, default_selling_price: 85 },
    ];

    console.log('  Seeding sample products...');
    for (const p of products) {
      await client.query(
        `INSERT INTO products (name, sku, category, unit, reorder_level, is_finished_good, default_selling_price)
         VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, 0))
         ON CONFLICT (sku) DO UPDATE SET
           default_selling_price = COALESCE(EXCLUDED.default_selling_price, products.default_selling_price)`,
        [
          p.name,
          p.sku,
          p.category,
          p.unit,
          p.reorder_level,
          p.is_finished_good,
          p.default_selling_price ?? 0,
        ]
      );
    }
    console.log('  ✓ Sample products ready');

    // ── Day 6: customer categories & sample customer ───────────────────────────
    console.log('  Seeding customer categories...');
    await client.query(`
      INSERT INTO customer_categories (name, default_discount_percent)
      VALUES ('Wholesaler', 5), ('Retailer', 2), ('Route', 3)
      ON CONFLICT (name) DO NOTHING
    `);
    await client.query(
      `INSERT INTO customers (name, address, phone, category_id, credit_limit)
       SELECT 'Demo Wholesaler (Kandy)', 'Kandy Road, Colombo', '0771112223', c.id, 500000
       FROM customer_categories c
       WHERE c.name = 'Wholesaler'
         AND NOT EXISTS (SELECT 1 FROM customers WHERE name = 'Demo Wholesaler (Kandy)')`
    );
    console.log('  ✓ Customer categories & demo customer ready');

    // ── Day 7: demo sales rep, route, shop (optional) ─────────────────────────
    const { rows: repRole } = await client.query(`SELECT id FROM roles WHERE name = 'sales_rep' LIMIT 1`);
    if (repRole.length > 0) {
      const repPassword = process.env.REP_DEFAULT_PASSWORD || 'Rep@NDE2026!';
      const repHash = await bcrypt.hash(repPassword, SALT_ROUNDS);
      await client.query(
        `INSERT INTO users (username, email, password_hash, full_name, role_id)
         VALUES ('fieldrep', 'fieldrep@niolla.tech', $1, 'Field Sales Rep', $2)
         ON CONFLICT (username) DO NOTHING`,
        [repHash, repRole[0].id]
      );
      await client.query(
        `INSERT INTO salespersons (user_id, kind)
         SELECT u.id, 'sales_rep' FROM users u
         WHERE u.username = 'fieldrep'
           AND NOT EXISTS (SELECT 1 FROM salespersons sp WHERE sp.user_id = u.id)`
      );
      const { rows: spId } = await client.query(
        `SELECT sp.id FROM salespersons sp
         JOIN users u ON u.id = sp.user_id WHERE u.username = 'fieldrep' LIMIT 1`
      );
      const { rows: custId } = await client.query(
        `SELECT id FROM customers WHERE name = 'Demo Wholesaler (Kandy)' LIMIT 1`
      );
      if (spId.length && custId.length) {
        await client.query(
          `INSERT INTO sales_routes (name, region, assigned_salesperson_id)
           SELECT 'Colombo North', 'Western', $1
           WHERE NOT EXISTS (SELECT 1 FROM sales_routes WHERE name = 'Colombo North')`,
          [spId[0].id]
        );
        const { rows: rt } = await client.query(`SELECT id FROM sales_routes WHERE name = 'Colombo North' LIMIT 1`);
        if (rt.length) {
          await client.query(
            `INSERT INTO shops (name, customer_id, route_id, next_visit_date)
             SELECT 'Demo Shop — Main Road', $1, $2, CURRENT_DATE - 1
             WHERE NOT EXISTS (SELECT 1 FROM shops WHERE name = 'Demo Shop — Main Road')`,
            [custId[0].id, rt[0].id]
          );
        }
      }
      console.log('  ✓ Day 7 demo route/shop (user fieldrep / REP_DEFAULT_PASSWORD)');
    }

    await client.query('COMMIT');
    console.log('\n  Seed complete.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

console.log('\n--- NDE: Database Seed ---\n');
seed()
  .then(() => process.exit(0))
  .catch(err => {
    console.error('\nSeed error:', err.message);
    process.exit(1);
  });
