#!/usr/bin/env node
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const { pool } = require('../dist/db/pool');
const { withTransaction } = require('../dist/seller/db');
const { undoJoin } = require('../dist/accounts/join');
const { afterJoin } = require('../dist/controllers/account.controller');

async function main() {
  const id = process.argv[2];
  if (!id) {
    const { rows } = await pool.query('SELECT id, main_id, other_id, created_at, undone_at FROM account_joins ORDER BY created_at DESC LIMIT 50');
    for (const r of rows) console.log(`${r.id}  main ${r.main_id}  joined ${r.other_id}  ${new Date(r.created_at).toISOString()}${r.undone_at ? '  undone' : ''}`);
    console.log('\nRun again with a join id to undo it.');
    return;
  }
  const result = await withTransaction((tx) => undoJoin(tx, id));
  await afterJoin(result);
  console.log(`Undone. ${result.otherId} is its own account again.`);
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => pool.end().then(() => process.exit()));
