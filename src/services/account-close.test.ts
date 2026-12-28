/**
 * Closing an account, against the real schema (migration v17).
 *
 * Closing is the history-keeping alternative to deleting: every transaction
 * stays, the account leaves net worth, and a bank link is torn down so the
 * bank stops being polled. Money still in the account at closing stops
 * counting on the closing date, not before it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb, type Harness } from '../test/sqlite-harness';

const WS = 'ws-1';

let db: Harness;

const { deleteSessionMock } = vi.hoisted(() => ({ deleteSessionMock: vi.fn() }));

vi.mock('@tauri-apps/plugin-http', () => ({ fetch: vi.fn() }));

vi.mock('../db/database', () => ({
  getDb: vi.fn(async () => db),
  withTransaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => db.transaction(fn as never)),
}));

vi.mock('../lib/active-koinkat-account', () => ({
  requireActiveKoinkatAccountId: vi.fn(() => WS),
  getActiveKoinkatAccountId: vi.fn(() => WS),
  captureWorkspace: vi.fn(() => ({ id: WS, assertUnchanged: () => {} })),
}));

vi.mock('./enable-banking-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./enable-banking-service')>();
  return { ...actual, deleteSession: deleteSessionMock };
});

vi.mock('./exchange-rate-service', () => ({
  getLatestCachedRates: vi.fn(async () => ({ usd: '1', eur: '1' })),
  getRatesForDate: vi.fn(async () => ({ usd: '1', eur: '1' })),
}));

vi.mock('./budget-service', () => ({
  applyAutoCaptureForTransaction: vi.fn(async () => undefined),
}));

import {
  closeAccount,
  reopenAccount,
  listAccounts,
  getAccountById,
  pinAccount,
} from './account-service';
import { buildAccountOverview, buildYearlySummary } from './reporting-service';

async function account(id: string, balance: string, isManual = 1) {
  await db.execute(
    `INSERT INTO accounts (id, koinkat_account_id, name, currency, current_balance, is_manual)
     VALUES (?, ?, ?, 'EUR', ?, ?)`,
    [id, WS, `Account ${id}`, balance, isManual],
  );
}

async function expense(id: string, accountId: string, amount: string, date: string) {
  await db.execute(
    `INSERT INTO transactions
       (id, koinkat_account_id, account_id, type, amount, currency, exchange_rate,
        amount_in_account_ccy, date, status)
     VALUES (?, ?, ?, 'expense', ?, 'EUR', '1', ?, ?, 'booked')`,
    [id, WS, accountId, amount, amount, date],
  );
}

async function connection(id: string, sessionId: string | null = `sess-${id}`) {
  await db.execute(
    `INSERT INTO bank_connections (id, koinkat_account_id, aspsp_name, aspsp_country, session_id, status)
     VALUES (?, ?, 'Test Bank', 'IT', ?, 'active')`,
    [id, WS, sessionId],
  );
}

async function link(id: string, connectionId: string, accountId: string) {
  await db.execute(
    `INSERT INTO linked_accounts (id, koinkat_account_id, bank_connection_id, account_id, external_account_uid)
     VALUES (?, ?, ?, ?, ?)`,
    [id, WS, connectionId, accountId, `uid-${id}`],
  );
}

async function count(sql: string, params: unknown[] = []): Promise<number> {
  const rows = await db.select<{ n: number }[]>(sql, params);
  return Number(rows[0].n);
}

beforeEach(async () => {
  db = await createTestDb();
  deleteSessionMock.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  db.close();
});

describe('closeAccount', () => {
  it('keeps every transaction and the balance, and marks the account closed', async () => {
    await account('main', '250.00');
    await expense('coffee', 'main', '4.50', '2026-11-02');
    await expense('rent', 'main', '800.00', '2026-11-01');
    await pinAccount('main');

    const result = await closeAccount('main');

    expect(result).toEqual({ sessionRevoked: true });
    const closed = await getAccountById('main');
    expect(closed?.closedAt).not.toBeNull();
    expect(closed?.currentBalance).toBe('250.00');
    expect(closed?.isPinned).toBe(false);
    expect(await count('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?', ['main'])).toBe(2);
    expect(deleteSessionMock).not.toHaveBeenCalled();
  });

  it('revokes and removes a bank connection that served only this account', async () => {
    await account('fineco', '0.00', 0);
    await expense('old', 'fineco', '10.00', '2026-10-01');
    await connection('conn-1');
    await link('la-1', 'conn-1', 'fineco');

    const result = await closeAccount('fineco');

    expect(result.sessionRevoked).toBe(true);
    expect(deleteSessionMock).toHaveBeenCalledWith('sess-conn-1');
    expect(await count('SELECT COUNT(*) AS n FROM linked_accounts')).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM bank_connections')).toBe(0);
    const closed = await getAccountById('fineco');
    expect(closed?.isManual).toBe(true);
    expect(await count('SELECT COUNT(*) AS n FROM transactions')).toBe(1);
  });

  it('keeps a connection that still serves other accounts, without revoking it', async () => {
    await account('checking', '100.00', 0);
    await account('savings', '900.00', 0);
    await connection('conn-1');
    await link('la-checking', 'conn-1', 'checking');
    await link('la-savings', 'conn-1', 'savings');

    const result = await closeAccount('checking');

    expect(result.sessionRevoked).toBe(true);
    expect(deleteSessionMock).not.toHaveBeenCalled();
    expect(await count('SELECT COUNT(*) AS n FROM bank_connections')).toBe(1);
    const links = await db.select<{ id: string }[]>('SELECT id FROM linked_accounts');
    expect(links.map((l) => l.id)).toEqual(['la-savings']);
    expect((await getAccountById('savings'))?.closedAt).toBeNull();
  });

  it('closes anyway, and reports it, when the consent cannot be revoked', async () => {
    deleteSessionMock.mockRejectedValue(new Error('Network request failed'));
    await account('fineco', '0.00', 0);
    await connection('conn-1');
    await link('la-1', 'conn-1', 'fineco');

    const result = await closeAccount('fineco');

    expect(result).toEqual({ sessionRevoked: false, revocationError: 'Network request failed' });
    expect((await getAccountById('fineco'))?.closedAt).not.toBeNull();
    expect(await count('SELECT COUNT(*) AS n FROM bank_connections')).toBe(0);
  });

  it('does not touch a demo connection or one without a session at the bank', async () => {
    await account('demo', '0.00', 0);
    await db.execute(
      `INSERT INTO bank_connections (id, koinkat_account_id, aspsp_name, aspsp_country, session_id, status, is_demo)
       VALUES ('conn-demo', ?, 'Mock', 'FI', 'sess-demo', 'active', 1)`,
      [WS],
    );
    await link('la-demo', 'conn-demo', 'demo');

    await closeAccount('demo');

    expect(deleteSessionMock).not.toHaveBeenCalled();
    expect(await count('SELECT COUNT(*) AS n FROM bank_connections')).toBe(0);
  });

  it('is a no-op on an account that is already closed', async () => {
    await account('main', '0.00');
    await closeAccount('main');
    const first = (await getAccountById('main'))?.closedAt;

    await closeAccount('main');

    expect((await getAccountById('main'))?.closedAt).toBe(first);
  });

  it('rejects an account outside the workspace', async () => {
    await db.execute(
      `INSERT INTO accounts (id, koinkat_account_id, name, currency) VALUES ('foreign', 'ws-2', 'Foreign', 'EUR')`,
    );
    await expect(closeAccount('foreign')).rejects.toThrow('Account not found');
  });
});

describe('reopenAccount', () => {
  it('brings a closed account back with its balance', async () => {
    await account('main', '42.00');
    await closeAccount('main');

    await reopenAccount('main');

    const reopened = await getAccountById('main');
    expect(reopened?.closedAt).toBeNull();
    expect(reopened?.currentBalance).toBe('42.00');
  });
});

describe('closed accounts in the reports', () => {
  it('leave net worth, even with money still in them', async () => {
    await account('main', '1000.00');
    await account('fineco', '300.00');
    await closeAccount('fineco');

    const overview = await buildAccountOverview(await listAccounts(), 'EUR');

    expect(overview.totalBalance).toBe('1000.00');
  });

  it('count until the closing month and not after it', async () => {
    // fineco opened 2026 at 500, spent 200 in March, closed in June with
    // 300 still in it. main held 1000 all year.
    await account('main', '1000.00');
    await account('fineco', '300.00');
    await expense('march', 'fineco', '200.00', '2026-03-10');
    await closeAccount('fineco');
    await db.execute(
      "UPDATE accounts SET closed_at = '2026-06-15 10:00:00' WHERE id = 'fineco'",
    );

    const data = await buildYearlySummary({
      year: 2026,
      preferredCurrency: 'EUR',
      accounts: await listAccounts(),
    });
    const balance = (month: number) => data.rows.find((r) => r.month === month)!.balance;

    expect(data.totals.startingBalance).toBe('1500.00');
    expect(balance(2)).toBe('1500.00');
    expect(balance(3)).toBe('1300.00');
    expect(balance(5)).toBe('1300.00');
    expect(balance(6)).toBe('1000.00');
    expect(data.totals.currentBalance).toBe('1000.00');
  });

  it('closed in an earlier year leave this year untouched', async () => {
    await account('main', '1000.00');
    await account('old', '75.00');
    await closeAccount('old');
    await db.execute("UPDATE accounts SET closed_at = '2025-08-01 09:00:00' WHERE id = 'old'");

    const data = await buildYearlySummary({
      year: 2026,
      preferredCurrency: 'EUR',
      accounts: await listAccounts(),
    });

    expect(data.totals.startingBalance).toBe('1000.00');
    expect(data.totals.currentBalance).toBe('1000.00');
  });
});
