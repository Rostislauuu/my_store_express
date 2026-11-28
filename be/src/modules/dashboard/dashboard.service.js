// The staff dashboard's data (REDIS_DFA 4.3, EXP-9). Read-only reports in hand-written SQL:
// the aggregates (SUM, COUNT … FILTER, AVG, GROUP BY, HAVING) are PG-5's card items, and every
// time compared with now() uses the database clock.
const { QueryTypes } = require("sequelize");

const { env } = require("../../config/env");
const { sequelize } = require("../../models");
const { getCacheStats } = require("../../shared/cache");

const LOW_STOCK_AT = 3;
const select = (sql, replacements = {}) => sequelize.query(sql, { type: QueryTypes.SELECT, replacements });

/** Active products with this many units or fewer left to buy, fewest first. */
const lowStock = () =>
  select(
    `
    SELECT id, name, on_hand, reserved, on_hand - reserved AS available
    FROM   products
    WHERE  status = 'active' AND on_hand - reserved <= :limit
    ORDER  BY on_hand - reserved, id
    LIMIT  10
    `,
    { limit: LOW_STOCK_AT },
  );

/** Units in live checkout holds, per product: what's taken but not yet bought. */
const unitsHeld = () =>
  select(`
    SELECT p.id, p.name, SUM(ri.quantity)::int AS units, COUNT(DISTINCT r.id)::int AS holds
    FROM   reservation_items ri
    JOIN   reservations r ON r.id = ri.reservation_id
    JOIN   products p     ON p.id = ri.product_id
    WHERE  r.status = 'pending' AND r.expires_at > now()
    GROUP  BY p.id, p.name
    ORDER  BY units DESC, p.id
    LIMIT  10
  `);

/** Bought reservations: in total, and per store day over the last 7 days. Prices are the locked ones. */
async function revenue() {
  const [totals] = await select(`
    SELECT COUNT(DISTINCT r.id)::int                                                AS orders,
           COALESCE(SUM(ri.quantity * ri.unit_price), 0)::bigint                     AS cents,
           COUNT(DISTINCT r.id) FILTER (WHERE r.confirmed_at > now() - interval '7 days')::int AS orders_7d,
           COALESCE(SUM(ri.quantity * ri.unit_price)
                    FILTER (WHERE r.confirmed_at > now() - interval '7 days'), 0)::bigint AS cents_7d
    FROM   reservations r
    JOIN   reservation_items ri ON ri.reservation_id = r.id
    WHERE  r.status = 'confirmed'
  `);
  const days = await select(
    `
    SELECT to_char(date_trunc('day', r.confirmed_at AT TIME ZONE :zone), 'YYYY-MM-DD') AS day,
           COUNT(DISTINCT r.id)::int AS orders,
           SUM(ri.quantity * ri.unit_price)::bigint AS cents
    FROM   reservations r
    JOIN   reservation_items ri ON ri.reservation_id = r.id
    WHERE  r.status = 'confirmed' AND r.confirmed_at > now() - interval '7 days'
    GROUP  BY 1
    ORDER  BY 1 DESC
    `,
    { zone: env.cron.timeZone },
  );
  const toNumbers = (row) => ({ ...row, cents: Number(row.cents) });
  return {
    orders: totals.orders,
    cents: Number(totals.cents),
    orders7d: totals.orders_7d,
    cents7d: Number(totals.cents_7d),
    days: days.map(toNumbers),
  };
}

/**
 * Discontinued products still sitting in carts (CART_DFA situation 4). The LEFT JOIN keeps
 * products in no cart as a count of 0, and HAVING drops them.
 */
const discontinuedInCarts = () =>
  select(`
    SELECT p.id, p.name, COUNT(ci.cart_id)::int AS carts, COALESCE(SUM(ci.quantity), 0)::int AS units
    FROM   products p
    LEFT   JOIN cart_items ci ON ci.product_id = p.id
    WHERE  p.status = 'discontinued'
    GROUP  BY p.id, p.name
    HAVING COUNT(ci.cart_id) > 0
    ORDER  BY carts DESC, p.id
    LIMIT  10
  `);

/** Per job over 7 days: runs, failures, skips, average and longest duration (CRON-5). */
const jobSummary = () =>
  select(`
    SELECT job,
           COUNT(*)::int                                    AS runs,
           COUNT(*) FILTER (WHERE status = 'failed')::int   AS failed,
           COUNT(*) FILTER (WHERE status = 'skipped')::int  AS skipped,
           ROUND(AVG(duration_ms))::int                     AS avg_ms,
           MAX(duration_ms)                                 AS max_ms,
           MAX(started_at)                                  AS last_started_at
    FROM   job_runs
    WHERE  started_at > now() - interval '7 days'
    GROUP  BY job
    ORDER  BY job
  `);

const recentRuns = () =>
  select(`
    SELECT id, job, trigger, status, started_at, duration_ms, items, error
    FROM   job_runs
    ORDER  BY started_at DESC, id DESC
    LIMIT  20
  `);

/** Everything the page shows, read at once. */
async function getDashboard() {
  const [cache, low, held, sales, discontinued, jobs, runs] = await Promise.all([
    getCacheStats(),
    lowStock(),
    unitsHeld(),
    revenue(),
    discontinuedInCarts(),
    jobSummary(),
    recentRuns(),
  ]);
  return {
    cache,
    stock: { lowStockAt: LOW_STOCK_AT, low, held, discontinued },
    revenue: sales,
    jobs: { summary: jobs, recent: runs },
  };
}

module.exports = { getDashboard };
