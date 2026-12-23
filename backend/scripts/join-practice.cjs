#!/usr/bin/env node
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const { pool } = require('../dist/db/pool');
const { planJoin } = require('../dist/accounts/join');

async function main() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const { rows: groups } = await client.query(
      `SELECT duka_phone(phone) AS phone,
              array_agg(id::text ORDER BY (phone_verified_at IS NOT NULL) DESC, (role = 'customer') DESC, created_at) AS ids
         FROM users WHERE merged_into IS NULL AND is_active AND role <> 'admin'
        GROUP BY 1 HAVING count(*) > 1 ORDER BY 1`
    );
    let joins = 0;
    let blocked = 0;
    for (const group of groups) {
      console.log(`\nNumber ending ${group.phone.slice(-4)}: ${group.ids.length} accounts`);
      for (const other of group.ids.slice(1)) {
        const plan = await planJoin(client, group.ids[0], other);
        joins += 1;
        if (plan.blockers.length) blocked += 1;
        const rows = Object.entries(plan.counts).map(([name, n]) => `${name} ${n}`).join(', ') || 'nothing';
        console.log(`  keep ${plan.main.id} (${plan.main.role}), join ${plan.other.id} (${plan.other.role})`);
        console.log(`    would move: ${rows}`);
        if (plan.blockers.length) console.log(`    cannot join yet: ${plan.blockers.join(' ')}`);
      }
    }
    console.log(`\n${groups.length} numbers with more than one account, ${joins} possible joins, ${blocked} blocked. Nothing was changed.`);
    console.log('A join still needs an SMS code and the other account’s password from its owner.');
    await client.query('ROLLBACK');
  } finally {
    client.release();
    await pool.end();
  }
}

main().then(() => process.exit(0), (err) => { console.error(err.message); process.exit(1); });
