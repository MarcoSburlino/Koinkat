import { getDb, withTransaction } from '../db/database';
import { qCent, dec } from '../domain/money';
import { DEFAULT_COLOR } from '../domain/colors';
import { isSupportedCurrency } from '../domain/currencies';
import {
  captureWorkspace,
  requireActiveKoinkatAccountId,
} from '../lib/active-koinkat-account';
import { purgeAccountTransactions } from './transaction-service';
import * as ebService from './enable-banking-service';
import type { Account, AccountRow, BankConnectionRow } from '../types/models';
import { toAccount } from '../types/models';

export async function createAccount(params: {
  name: string;
  currency: string;
  color?: string;
  startingBalance?: string;
}): Promise<Account> {
  const name = params.name.trim();
  if (!name) throw new Error('Account name is required');

  const currency = params.currency.toUpperCase();
  if (currency.length !== 3 || !isSupportedCurrency(currency)) {
    throw new Error('Currency must be a valid 3-letter ISO 4217 code');
  }

  const color = params.color ?? DEFAULT_COLOR;
  const balance = params.startingBalance
    ? qCent(dec(params.startingBalance)).toFixed(2)
    : '0.00';

  const koinkatAccountId = requireActiveKoinkatAccountId();
  const id = crypto.randomUUID();
  const db = await getDb();

  await db.execute(
    `INSERT INTO accounts (id, koinkat_account_id, name, currency, color, current_balance, is_manual)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [id, koinkatAccountId, name, currency, color, balance],
  );

  const rows = await db.select<AccountRow[]>(
    'SELECT * FROM accounts WHERE id = ? AND koinkat_account_id = ?',
    [id, koinkatAccountId],
  );
  return toAccount(rows[0]);
}

export async function listAccounts(): Promise<Account[]> {
  const koinkatAccountId = requireActiveKoinkatAccountId();
  const db = await getDb();
  const rows = await db.select<AccountRow[]>(
    'SELECT * FROM accounts WHERE koinkat_account_id = ? ORDER BY is_pinned DESC, created_at DESC',
    [koinkatAccountId],
  );
  return rows.map(toAccount);
}

export async function getAccountById(id: string): Promise<Account | null> {
  const koinkatAccountId = requireActiveKoinkatAccountId();
  const db = await getDb();
  const rows = await db.select<AccountRow[]>(
    'SELECT * FROM accounts WHERE id = ? AND koinkat_account_id = ?',
    [id, koinkatAccountId],
  );
  return rows.length > 0 ? toAccount(rows[0]) : null;
}

export async function updateAccount(
  id: string,
  changes: { name?: string; color?: string },
): Promise<Account | null> {
  const koinkatAccountId = requireActiveKoinkatAccountId();
  const db = await getDb();

  // Fragments are hardcoded literals only - never interpolate user input into a clause string; bind values via '?'.
  const setClauses: string[] = [];
  const values: unknown[] = [];

  if (changes.name !== undefined) {
    const name = changes.name.trim();
    if (!name) throw new Error('Account name is required');
    setClauses.push('name = ?');
    values.push(name);
  }
  if (changes.color !== undefined) {
    setClauses.push('color = ?');
    values.push(changes.color);
  }

  if (setClauses.length === 0) return getAccountById(id);

  setClauses.push("updated_at = datetime('now')");
  values.push(id, koinkatAccountId);

  await db.execute(
    `UPDATE accounts SET ${setClauses.join(', ')} WHERE id = ? AND koinkat_account_id = ?`,
    values,
  );

  return getAccountById(id);
}

export async function deleteAccount(id: string): Promise<boolean> {
  const koinkatAccountId = requireActiveKoinkatAccountId();
  const existing = await getAccountById(id);
  if (!existing) return false;

  // The FK `ON DELETE CASCADE` on transactions would drop every row touching
  // this account WITHOUT running balance math - transfers would leave the
  // counter-account's balance permanently desynced, and repayment children
  // on other accounts would vanish without recomputing their parents' nets.
  // Purge the transactions with proper reversal first, then delete the row.
  return withTransaction(async (tx) => {
    await purgeAccountTransactions(id, tx);
    const result = await tx.execute(
      'DELETE FROM accounts WHERE id = ? AND koinkat_account_id = ?',
      [id, koinkatAccountId],
    );
    return result.rowsAffected > 0;
  });
}

export interface CloseAccountResult {
  /**
   * Whether the bank consent behind this account is known to be gone: it
   * was revoked now, or there was none to revoke (manual account, a
   * connection still serving other accounts, a demo connection, or EB
   * already returned 404). `false` means revocation failed: the account is
   * closed anyway, but the consent at the bank may still be live.
   */
  sessionRevoked: boolean;
  /** Why revocation failed. Set only when `sessionRevoked` is false. */
  revocationError?: string;
}

/**
 * Close an account: keep every transaction, stop treating it as a live
 * account. Unlike `deleteAccount`, nothing is purged and no balance is
 * touched, so past spending, budgets and reports stay as they were.
 *
 * - The account leaves the dashboard, net worth and the account pickers.
 *   Any money still in it stops counting from the closing date
 *   (`buildAccountOverview`, `balanceFlowsSince` in reporting-service).
 * - A bank link is removed, so sync stops. When the account was the only
 *   one on its connection, the consent is revoked at Enable Banking and the
 *   connection is deleted, the same as `disconnectBank`.
 * - The account becomes manual and is unpinned.
 *
 * Closing an already closed account is a no-op.
 */
export async function closeAccount(id: string): Promise<CloseAccountResult> {
  const ws = captureWorkspace();
  const db = await getDb();
  const rows = await db.select<AccountRow[]>(
    'SELECT * FROM accounts WHERE id = ? AND koinkat_account_id = ?',
    [id, ws.id],
  );
  if (rows.length === 0) throw new Error('Account not found');
  if (rows[0].closed_at) return { sessionRevoked: true };

  // Connections that serve ONLY this account lose their last account, so
  // their consent is revoked and the row removed. A connection that also
  // serves other accounts (one login, several bank accounts) keeps syncing
  // those; only this account's link goes.
  const emptied = await db.select<BankConnectionRow[]>(
    `SELECT DISTINCT bc.* FROM bank_connections bc
       JOIN linked_accounts la ON la.bank_connection_id = bc.id
      WHERE la.account_id = ? AND bc.koinkat_account_id = ?
        AND NOT EXISTS (
          SELECT 1 FROM linked_accounts other
           WHERE other.bank_connection_id = bc.id AND other.account_id != ?
        )`,
    [id, ws.id, id],
  );

  // Revocation is best-effort, as in `disconnectBank`: the user asked to
  // close the account, so it closes either way, but a failure is reported.
  let sessionRevoked = true;
  let revocationError: string | undefined;
  for (const conn of emptied) {
    if (!conn.session_id || conn.is_demo) continue;
    try {
      await ebService.deleteSession(conn.session_id);
    } catch (err) {
      sessionRevoked = false;
      revocationError = err instanceof Error ? err.message : String(err);
    }
  }

  ws.assertUnchanged();
  await withTransaction(async (tx) => {
    await tx.execute(
      'DELETE FROM linked_accounts WHERE account_id = ? AND koinkat_account_id = ?',
      [id, ws.id],
    );
    for (const conn of emptied) {
      // Re-checked inside the transaction: a link added since the read
      // above keeps the connection alive.
      await tx.execute(
        `DELETE FROM bank_connections
          WHERE id = ? AND koinkat_account_id = ?
            AND NOT EXISTS (SELECT 1 FROM linked_accounts WHERE bank_connection_id = ?)`,
        [conn.id, ws.id, conn.id],
      );
    }
    await tx.execute(
      `UPDATE accounts
          SET closed_at = datetime('now'), is_manual = 1, is_pinned = 0,
              updated_at = datetime('now')
        WHERE id = ? AND koinkat_account_id = ? AND closed_at IS NULL`,
      [id, ws.id],
    );
  });

  return sessionRevoked
    ? { sessionRevoked: true }
    : { sessionRevoked: false, revocationError };
}

/**
 * Reopen a closed account. It comes back as a manual account with the
 * balance it had at closing; the bank link removed at closing is not
 * restored.
 */
export async function reopenAccount(id: string): Promise<void> {
  const koinkatAccountId = requireActiveKoinkatAccountId();
  const db = await getDb();
  await db.execute(
    `UPDATE accounts SET closed_at = NULL, updated_at = datetime('now')
      WHERE id = ? AND koinkat_account_id = ?`,
    [id, koinkatAccountId],
  );
}

export async function pinAccount(id: string): Promise<void> {
  const koinkatAccountId = requireActiveKoinkatAccountId();
  // Atomic clear-then-set: a failure between the two would leave the
  // workspace with no pinned account at all.
  await withTransaction(async (tx) => {
    await tx.execute(
      "UPDATE accounts SET is_pinned = 0, updated_at = datetime('now') WHERE koinkat_account_id = ? AND is_pinned = 1",
      [koinkatAccountId],
    );
    await tx.execute(
      "UPDATE accounts SET is_pinned = 1, updated_at = datetime('now') WHERE id = ? AND koinkat_account_id = ?",
      [id, koinkatAccountId],
    );
  });
}

export async function unpinAccount(id: string): Promise<void> {
  const koinkatAccountId = requireActiveKoinkatAccountId();
  const db = await getDb();
  await db.execute(
    "UPDATE accounts SET is_pinned = 0, updated_at = datetime('now') WHERE id = ? AND koinkat_account_id = ?",
    [id, koinkatAccountId],
  );
}
