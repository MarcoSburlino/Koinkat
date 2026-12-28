-- Migration v17: closed accounts
--
-- Closing an account keeps its history. The account leaves the dashboard,
-- net worth and the account pickers, but every transaction stays, so past
-- spending, budgets and reports are unchanged. `closed_at` is NULL for an
-- open account and the closing time (UTC, datetime('now')) otherwise.
--
-- A closed account's `current_balance` is left as it was: it is the amount
-- still in the account at closing. From `closed_at` on, the account counts
-- as 0 wherever balances are summed (`buildAccountOverview` and
-- `balanceFlowsSince` in `src/services/reporting-service.ts`), so the
-- reports drop that amount on the closing date instead of rewriting the
-- past.

ALTER TABLE accounts ADD COLUMN closed_at TEXT;
