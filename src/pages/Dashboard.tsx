import { UPPERCASE_LABEL } from '../lib/label-styles';
import { useEffect, useState, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus,
  Star,
  Pencil,
  Trash2,
  ArrowLeftRight,
  List,
  RefreshCw,
  Building2,
  History,
  ArrowRight,
  ListChecks,
  Users,
  TriangleAlert,
  X,
  TrendingUp,
  TrendingDown,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import { categoricalColor } from '../lib/chart-style';
import { NetWorthCard } from '../components/dashboard/NetWorthCard';
import { BalanceTrendCard } from '../components/dashboard/BalanceTrendCard';
import { Meter } from '../components/ui/Meter';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Modal } from '../components/ui/Modal';
import { InfoBanner } from '../components/ui/InfoBanner';
import { PageHeader } from '../components/layout/PageHeader';
import { useAppStore } from '../stores/app-store';
import { useDataChanged } from '../hooks/useDataChanged';
import { useBankStore, FX_UNAVAILABLE_MSG, SYNC_INCOMPLETE_MSG } from '../stores/bank-store';
import { ensureTodayRates } from '../services/exchange-rate-service';
import { useKoinkatAccountStore } from '../stores/koinkat-account-store';
import { getActiveKoinkatAccountId } from '../lib/active-koinkat-account';
import { formatAmount } from '../lib/format';
import { MONTH_NAMES, previousMonth } from '../lib/date-constants';
import { dec } from '../domain/money';
import { getPercentageColor } from '../lib/budget-colors';
import { monthPace } from '../lib/budget-pace';
import * as accountService from '../services/account-service';
import * as transactionService from '../services/transaction-service';
import * as budgetService from '../services/budget-service';
import type { OpenSplitsSummary } from '../services/transaction-service';
import { buildAccountOverview, categoryBreakdown } from '../services/reporting-service';
import { deactivateSandbox } from '../services/demo-service';
import type { Account } from '../types/models';
import type { AccountOverview, CategoryBreakdownRow } from '../services/reporting-service';
import type { PeriodSpendingSummary } from '../services/budget-service';

// Session-scoped dismissal marker for the sandbox banner. Lives in
// sessionStorage so a dismissal survives in-app navigation but the banner
// returns on the next app launch - a sandbox workspace should never hide
// its nature permanently.
const SANDBOX_BANNER_DISMISSED_KEY = 'koinkat_sandbox_banner_dismissed';

export function Dashboard() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [overview, setOverview] = useState<AccountOverview | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Account | null>(null);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [closeTarget, setCloseTarget] = useState<Account | null>(null);
  const [closingAccount, setClosingAccount] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);
  // Shown after a close whose bank consent could not be revoked: the
  // account is closed, but the consent at the bank may still be live.
  const [closeNotice, setCloseNotice] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [openSplits, setOpenSplits] = useState<OpenSplitsSummary>({
    count: 0,
    uncoveredByCurrency: {},
    ids: [],
  });
  const [pendingCount, setPendingCount] = useState(0);
  const [sandboxBannerDismissed, setSandboxBannerDismissed] = useState(() => {
    try {
      const id = getActiveKoinkatAccountId();
      return id !== null && sessionStorage.getItem(SANDBOX_BANNER_DISMISSED_KEY) === id;
    } catch {
      return false;
    }
  });
  const settings = useAppStore((s) => s.settings);
  const pendingReviewCount = useAppStore((s) => s.pendingReviewCount);
  const transferSuggestionCount = useAppStore((s) => s.transferSuggestionCount);
  const refreshPendingReviewCount = useAppStore(
    (s) => s.refreshPendingReviewCount,
  );
  const {
    isConfigured,
    isDemoMode,
    isSyncing,
    syncIncomplete,
    lastSyncError,
    clearSyncError,
    connections,
    startSync,
    startFullResync,
    loadConfig,
    loadConnections,
    setFxError,
  } = useBankStore();
  const activeKoinkatAccount = useKoinkatAccountStore((s) => s.activeKoinkatAccount);
  const navigate = useNavigate();

  // Closed accounts keep their history (the balance trend still needs
  // them) but leave the cards, net worth and pickers.
  const openAccounts = accounts.filter((a) => !a.closedAt);
  const closedAccounts = accounts.filter((a) => a.closedAt);

  const connectionType = activeKoinkatAccount?.connectionType;
  const isBankDriven = connectionType === 'sandbox' || connectionType === 'linked';

  // Most-recent sync timestamp across active bank connections.
  // Used in the header pill - null when nothing has been synced yet or
  // when the workspace is purely manual.
  const lastSyncedAt = connections.reduce<string | null>((max, c) => {
    if (!c.lastSyncedAt) return max;
    if (!max || c.lastSyncedAt > max) return c.lastSyncedAt;
    return max;
  }, null);
  const showSyncPill = isConfigured;

  // Self-heal guard: only auto-attempt one FX refetch per mount when the
  // overview reports unconvertible balances (empty/stale rate cache).
  const didAttemptFxHealRef = useRef(false);
  const [refreshingRates, setRefreshingRates] = useState(false);

  const load = useCallback(async () => {
    const list = await accountService.listAccounts();
    setAccounts(list);
    const open = list.filter((a) => !a.closedAt);
    if (open.length > 0) {
      let ov = await buildAccountOverview(open, settings.preferredCurrency);
      // If some balances couldn't be converted, the rate cache is likely
      // empty/stale. Try once per mount to fetch today's rates, then rebuild
      // so the dashboard self-heals without a manual click.
      if (ov.unconvertibleCurrencies.length > 0 && !didAttemptFxHealRef.current) {
        didAttemptFxHealRef.current = true;
        const ok = await ensureTodayRates();
        setFxError(ok ? null : FX_UNAVAILABLE_MSG);
        if (ok) {
          ov = await buildAccountOverview(open, settings.preferredCurrency);
        }
      }
      setOverview(ov);
    } else {
      setOverview(null);
    }
    try {
      const splits = await transactionService.getOpenSplitsSummary();
      setOpenSplits(splits);
    } catch {
      setOpenSplits({ count: 0, uncoveredByCurrency: {}, ids: [] });
    }
    try {
      setPendingCount(await transactionService.countPendingTransactions());
    } catch {
      setPendingCount(0);
    }
  }, [settings.preferredCurrency, setFxError]);

  // Manual "Refresh rates" from the warning banner.
  const handleRefreshRates = useCallback(async () => {
    setRefreshingRates(true);
    try {
      const ok = await ensureTodayRates();
      setFxError(ok ? null : FX_UNAVAILABLE_MSG);
      didAttemptFxHealRef.current = true;
      await load();
    } finally {
      setRefreshingRates(false);
    }
  }, [load, setFxError]);

  useEffect(() => {
    load().catch(console.warn);
    loadConfig().catch(console.warn);
    loadConnections().catch(console.warn);
    refreshPendingReviewCount().catch(console.warn);
  }, [load, loadConfig, loadConnections, refreshPendingReviewCount]);

  // Any finished sync - the startup auto-sync included, which this page
  // used to load BEFORE - refreshes balances and cards in place. The sync
  // buttons below therefore only start the sync.
  useDataChanged(() => {
    load().catch(console.warn);
  });

  async function handleExitSandbox() {
    try {
      await deactivateSandbox();
      await loadConfig();
      await loadConnections();
      await load();
    } catch (err) {
      console.error('Failed to exit sandbox:', err);
    }
  }

  function handleDismissSandboxBanner() {
    try {
      const id = getActiveKoinkatAccountId();
      if (id) sessionStorage.setItem(SANDBOX_BANNER_DISMISSED_KEY, id);
    } catch {
      // sessionStorage unavailable - the banner stays hidden for this
      // mount only, which is an acceptable degradation.
    }
    setSandboxBannerDismissed(true);
  }

  async function handlePin(account: Account) {
    try {
      if (account.isPinned) {
        await accountService.unpinAccount(account.id);
      } else {
        await accountService.pinAccount(account.id);
      }
      await load();
    } catch (err) {
      console.error('Failed to toggle pin:', err);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deletingAccount) return;
    setDeletingAccount(true);
    setDeleteError(null);
    try {
      await accountService.deleteAccount(deleteTarget.id);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Failed to delete account',
      );
    } finally {
      setDeletingAccount(false);
    }
  }

  async function handleClose() {
    if (!closeTarget || closingAccount) return;
    setClosingAccount(true);
    setCloseError(null);
    try {
      const result = await accountService.closeAccount(closeTarget.id);
      setCloseNotice(
        result.sessionRevoked
          ? null
          : `${closeTarget.name} is closed, but Koinkat couldn't cancel its bank consent at Enable Banking (${result.revocationError ?? 'unknown error'}). The consent ends by itself when it expires, or you can revoke it from your bank.`,
      );
      setCloseTarget(null);
      await load();
      await loadConnections();
    } catch (err) {
      setCloseError(
        err instanceof Error ? err.message : 'Failed to close account',
      );
    } finally {
      setClosingAccount(false);
    }
  }

  async function handleReopen(account: Account) {
    try {
      await accountService.reopenAccount(account.id);
      await load();
    } catch (err) {
      console.error('Failed to reopen account:', err);
    }
  }

  return (
    <div>
      {/* Sandbox mode banner - dismissible for the current app session */}
      {isDemoMode && !sandboxBannerDismissed && (
        <div
          className="flex items-center justify-between rounded-lg px-4 py-2.5 mb-4"
          style={{ backgroundColor: 'var(--input-bg)', border: '1px solid var(--border)' }}
        >
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Sandbox mode - connected to Enable Banking sandbox
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => navigate('/settings')}
              className="text-xs cursor-pointer px-2 py-1 rounded"
              style={{ color: 'var(--primary)' }}
            >
              Switch to production
            </button>
            <button
              onClick={handleExitSandbox}
              className="text-xs cursor-pointer px-2 py-1 rounded"
              style={{ color: 'var(--danger)' }}
            >
              Exit sandbox
            </button>
            <button
              onClick={handleDismissSandboxBanner}
              aria-label="Hide the sandbox banner for this session"
              title="Hide for this session"
              className="cursor-pointer px-1.5 py-1 rounded flex items-center"
              style={{ color: 'var(--text-muted)' }}
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Standard page header (shared PageHeader component - Dashboard was
          the last page hand-rolling its own and had started to drift).
          Sync controls live in the right-side slot. */}
      <PageHeader
        serif
        label="Money"
        title="Financial overview"
        subtitle="Your balances and this month at a glance."
        right={
          showSyncPill ? (
            <>
              {/* Last-synced status pill - colored dot encodes freshness. */}
              <div
                className="flex items-center gap-2 px-3 h-[40px] rounded"
                style={{
                  backgroundColor: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-1)',
                }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: lastSyncError
                      ? 'var(--danger)'
                      : getSyncStatusColor(lastSyncedAt),
                  }}
                />
                <span
                  style={{
                    color: 'var(--text-secondary)',
                    fontSize: 'var(--fs-body-sm)',
                  }}
                >
                  {lastSyncedAt
                    ? `Synced ${formatRelativeTime(lastSyncedAt)}`
                    : 'Not yet synced'}
                </span>
              </div>
              <Button
                variant="ghost"
                onClick={() => startSync().catch(console.error)}
                disabled={isSyncing}
              >
                <RefreshCw size={16} className={isSyncing ? 'animate-spin' : ''} />
                {isSyncing ? 'Syncing...' : 'Sync'}
              </Button>
              {isBankDriven && (
                <Button
                  variant="ghost"
                  onClick={() => startFullResync().catch(console.error)}
                  disabled={isSyncing}
                  title="Clear delta cursor and re-fetch the last 180 days of transactions for every linked account."
                >
                  <History size={16} />
                  Resync history
                </Button>
              )}
            </>
          ) : undefined
        }
      />

      {/* One-time orientation tip for bank-driven workspaces: the sync →
          Review → analysis pipeline is invisible until you know it exists. */}
      {isBankDriven && (
        <InfoBanner
          storageKey="koinkat.tip.dashboardReview"
          title="How new transactions arrive"
          className="mb-6"
        >
          Each sync pulls transactions from your bank into the{' '}
          <Link to="/review" style={{ color: 'var(--primary)' }}>
            Review
          </Link>{' '}
          inbox with a suggested category. Confirming them teaches Koinkat
          your categories - after a few sessions most arrive pre-sorted.
        </InfoBanner>
      )}

      {/* Sync-failure notice - the last bank sync threw. Without this the
          failure is invisible: the pill keeps showing the stale "Synced X
          ago" and balances silently stop updating. Dismissible; Retry
          re-runs the same sync. */}
      {lastSyncError && (
        <div
          className="flex items-start gap-3 rounded-lg px-4 py-3 mb-6"
          style={{
            backgroundColor:
              'color-mix(in srgb, var(--danger) 10%, var(--surface))',
            border:
              '1px solid color-mix(in srgb, var(--danger) 35%, var(--border))',
          }}
        >
          <TriangleAlert
            size={20}
            strokeWidth={1.75}
            style={{ color: 'var(--danger)', flexShrink: 0, marginTop: 2 }}
          />
          <div className="flex-1 min-w-0">
            <p
              style={{
                color: 'var(--text)',
                fontSize: 'var(--fs-body)',
                fontWeight: 'var(--fw-medium)',
              }}
            >
              The last bank sync failed
            </p>
            <p
              className="break-words"
              style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-body-sm)' }}
            >
              {lastSyncError}
            </p>
          </div>
          <Button
            variant="ghost"
            onClick={() => startSync().catch(console.error)}
            disabled={isSyncing}
          >
            Retry
          </Button>
          <button
            onClick={clearSyncError}
            className="cursor-pointer p-1 rounded shrink-0"
            aria-label="Dismiss sync error"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Expired-consent notice - PSD2 consent always lapses within 180
          days, syncing then silently stops for that bank. Every user hits
          this eventually; without the banner it reads as "the app stopped
          working". */}
      {connections.some((c) => c.status === 'expired') && (
        <div
          className="flex items-start gap-3 rounded-lg px-4 py-3 mb-6"
          style={{
            backgroundColor:
              'color-mix(in srgb, var(--warning) 12%, var(--surface))',
            border:
              '1px solid color-mix(in srgb, var(--warning) 35%, var(--border))',
          }}
        >
          <TriangleAlert
            size={20}
            strokeWidth={1.75}
            style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 2 }}
          />
          <p
            className="flex-1 min-w-0"
            style={{ color: 'var(--text)', fontSize: 'var(--fs-body-sm)' }}
          >
            Bank consent expired for{' '}
            {connections
              .filter((c) => c.status === 'expired')
              .map((c) => c.aspspName)
              .join(', ')}
            {' '}- syncing is paused for{' '}
            {connections.filter((c) => c.status === 'expired').length === 1
              ? 'that bank'
              : 'those banks'}
            . Reconnect to resume; your accounts and history are kept.
          </p>
          <Button variant="primary" onClick={() => navigate('/bank-link')}>
            Reconnect
          </Button>
        </div>
      )}

      {/* Sync-incomplete notice - the bank's PSD2 rate limit truncated the
          last sync, so some transactions on the busiest accounts may be
          missing. Resolves itself on the next sync; hammering re-sync makes
          it worse, so we say so. */}
      {syncIncomplete && (
        <div
          className="flex items-start gap-3 rounded-lg px-4 py-3 mb-6"
          style={{
            backgroundColor:
              'color-mix(in srgb, var(--warning) 12%, var(--surface))',
            border:
              '1px solid color-mix(in srgb, var(--warning) 35%, var(--border))',
          }}
        >
          <TriangleAlert
            size={20}
            strokeWidth={1.75}
            style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 2 }}
          />
          <p
            className="flex-1 min-w-0"
            style={{ color: 'var(--text)', fontSize: 'var(--fs-body-sm)' }}
          >
            {SYNC_INCOMPLETE_MSG}
          </p>
        </div>
      )}

      {/* Review queue notification - appears when the categorization
          engine has flagged bank-imported transactions that need user
          confirmation or correction. */}
      {(pendingReviewCount > 0 || transferSuggestionCount > 0) && (
        <div
          className="flex items-center gap-3 rounded-lg px-4 py-3 mb-6"
          style={{
            backgroundColor:
              'color-mix(in srgb, var(--primary) 10%, var(--surface))',
            border:
              '1px solid color-mix(in srgb, var(--primary) 30%, var(--border))',
          }}
        >
          <ListChecks
            size={20}
            strokeWidth={1.75}
            style={{ color: 'var(--primary)' }}
          />
          <div className="flex-1 min-w-0">
            <p
              style={{
                color: 'var(--text)',
                fontSize: 'var(--fs-body)',
                fontWeight: 'var(--fw-medium)',
              }}
            >
              {pendingReviewCount > 0
                ? `${pendingReviewCount} transaction${pendingReviewCount !== 1 ? 's' : ''} need your review`
                : `${transferSuggestionCount} possible transfer${transferSuggestionCount !== 1 ? 's' : ''} to confirm`}
            </p>
            <p
              style={{
                color: 'var(--text-muted)',
                fontSize: 'var(--fs-body-sm)',
              }}
            >
              {pendingReviewCount > 0
                ? 'We categorized them automatically. Confirm or correct each one to train the system.'
                : 'Money moved between your own accounts is not income or spending.'}
              {pendingReviewCount > 0 &&
                transferSuggestionCount > 0 &&
                ` Also ${transferSuggestionCount} possible transfer${transferSuggestionCount !== 1 ? 's' : ''} between your accounts.`}
            </p>
          </div>
          <Button variant="primary" onClick={() => navigate('/review')}>
            Review now
          </Button>
        </div>
      )}

      {/* Open splits notification - appears when there are expense rows
          flagged as split_status='open'. Shows a per-currency breakdown
          of how much the user is still net out-of-pocket across them. */}
      {openSplits.count > 0 && (
        <div
          className="flex items-center gap-3 rounded-lg px-4 py-3 mb-6"
          style={{
            backgroundColor:
              'color-mix(in srgb, var(--primary) 8%, var(--surface))',
            border:
              '1px solid color-mix(in srgb, var(--primary) 20%, var(--border))',
          }}
        >
          <Users
            size={20}
            strokeWidth={1.75}
            style={{ color: 'var(--primary)' }}
          />
          <div className="flex-1 min-w-0">
            <p
              style={{
                color: 'var(--text)',
                fontSize: 'var(--fs-body)',
                fontWeight: 'var(--fw-medium)',
              }}
            >
              {openSplits.count} open split expense
              {openSplits.count !== 1 ? 's' : ''}
            </p>
            <p
              data-privacy-field
              style={{
                color: 'var(--text-muted)',
                fontSize: 'var(--fs-body-sm)',
              }}
            >
              Net out-of-pocket:{' '}
              {Object.entries(openSplits.uncoveredByCurrency)
                .map(
                  ([ccy, amt]) =>
                    `${formatAmount(amt, settings.decimalSeparator)} ${ccy}`,
                )
                .join(' · ')}
            </p>
          </div>
          <Button
            variant="secondary"
            onClick={() => navigate('/transactions?splits=open')}
          >
            View
          </Button>
        </div>
      )}

      {/* FX-unavailable warning - shown when one or more account balances
          couldn't be converted to the preferred currency (empty/stale rate
          cache). Non-dismissible: it's a data-integrity warning, not a tip.
          The net-worth total excludes these accounts until rates load. */}
      {overview && overview.unconvertibleCurrencies.length > 0 && (
        <InfoBanner
          variant="warning"
          title="Exchange rates unavailable"
          className="mb-6"
        >
          <div className="flex items-start justify-between gap-3">
            <span>
              Balances in{' '}
              {overview.unconvertibleCurrencies
                .map((c) => c.toUpperCase())
                .join(', ')}
              can’t be converted to {overview.currency} right now, so they’re
              excluded from your net worth. Check your connection and refresh.
            </span>
            <Button
              variant="secondary"
              onClick={handleRefreshRates}
              disabled={refreshingRates}
            >
              {refreshingRates ? 'Refreshing…' : 'Refresh rates'}
            </Button>
          </div>
        </InfoBanner>
      )}

      {/* Hero row: net worth with its account split (left) and how the
          balance moved this year (right). Each account is listed once. */}
      <div className="grid grid-cols-1 lg:grid-cols-[5fr_7fr] gap-4 mb-4 lg:items-stretch">
        <NetWorthCard
          overview={overview}
          accountCount={openAccounts.length}
          pendingCount={pendingCount}
          decimalSeparator={settings.decimalSeparator}
        />
        {accounts.length > 0 ? (
          <BalanceTrendCard
            accounts={accounts}
            preferredCurrency={settings.preferredCurrency}
            decimalSeparator={settings.decimalSeparator}
          />
        ) : (
          <Card className="h-full flex items-center justify-center">
            <p style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-body-sm)' }}>
              Your balance history appears here once you have an account.
            </p>
          </Card>
        )}
      </div>

      {/* "This month" pulse - answers the question the user actually opens
          the app with ("how am I doing this month?"): spent so far, trend
          vs last month, budget pace, top categories. */}
      {accounts.length > 0 && (
        <MonthPulseCard
          preferredCurrency={settings.preferredCurrency}
          decimalSeparator={settings.decimalSeparator}
        />
      )}

      {/* Accounts Section - action buttons live here (context-specific).
          Sync controls live in the page header, not here. */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
        <h2
          className="text-lg font-semibold"
          style={{ color: 'var(--text)', fontFamily: 'var(--font-head)' }}
        >
          Your accounts
        </h2>
        <div className="flex gap-2 flex-wrap">
          {isBankDriven ? (
            /* Bank-driven: the only write action here is "link another bank".
               Sync/resync already live in the page header above. */
            <Link to="/bank-link">
              <Button variant="primary">
                <Plus size={16} />
                Add account
              </Button>
            </Link>
          ) : (
            /* Manual workspace: full write-action palette. */
            <>
              <Link to="/transactions/create">
                <Button variant="primary">
                  <Plus size={16} />
                  Transaction
                </Button>
              </Link>
              <Link to="/transactions/transfer">
                <Button variant="secondary">
                  <ArrowLeftRight size={16} />
                  Transfer
                </Button>
              </Link>
              {isConfigured && (
                <Link to="/bank-link">
                  <Button variant="secondary">
                    <Building2 size={16} />
                    Link Bank
                  </Button>
                </Link>
              )}
              <Link to="/accounts/create">
                <Button variant="secondary">
                  <Plus size={16} />
                  Account
                </Button>
              </Link>
            </>
          )}
        </div>
      </div>

      {closeNotice && (
        <div
          className="flex items-start gap-3 rounded-lg px-4 py-3 mb-4"
          style={{
            backgroundColor:
              'color-mix(in srgb, var(--warning) 12%, var(--surface))',
            border:
              '1px solid color-mix(in srgb, var(--warning) 35%, var(--border))',
          }}
        >
          <TriangleAlert
            size={20}
            strokeWidth={1.75}
            style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 2 }}
          />
          <p
            className="flex-1 min-w-0 break-words"
            style={{ color: 'var(--text-secondary)', fontSize: 'var(--fs-body-sm)' }}
          >
            {closeNotice}
          </p>
          <button
            onClick={() => setCloseNotice(null)}
            className="cursor-pointer p-1 rounded shrink-0"
            aria-label="Dismiss"
            style={{ color: 'var(--text-muted)' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {openAccounts.length === 0 ? (
        <Card>
          <div className="text-center py-10 flex flex-col items-center gap-3">
            <div
              className="w-12 h-12 rounded-full flex items-center justify-center"
              style={{
                backgroundColor: 'var(--surface-alt)',
                border: '1px solid var(--border)',
              }}
            >
              <Plus size={20} style={{ color: 'var(--text-secondary)' }} />
            </div>
            <p
              style={{
                color: 'var(--text-secondary)',
                fontSize: 'var(--fs-body-sm)',
              }}
            >
              {closedAccounts.length > 0
                ? 'No open accounts. Create one, or reopen a closed account below.'
                : 'No accounts yet. Create your first account to get started.'}
            </p>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {openAccounts.map((account) => {
            const stripeColor = account.isPinned
              ? 'var(--accent)'
              : account.color || 'var(--border-strong)';
            return (
              <div
                key={account.id}
                className="relative overflow-hidden group"
                style={{
                  backgroundColor: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-2)',
                  boxShadow: 'var(--elev-1)',
                  transitionProperty: 'transform, box-shadow',
                  transitionDuration: 'var(--dur-std)',
                  transitionTimingFunction: 'var(--ease-standard)',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.boxShadow = 'var(--elev-2)';
                  e.currentTarget.style.transform = 'translateY(-1px)';
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.boxShadow = 'var(--elev-1)';
                  e.currentTarget.style.transform = 'translateY(0)';
                }}
              >
                {/* 4px LEFT border stripe - card identity lives here.
                    Uses --accent for pinned accounts, account color otherwise. */}
                <div
                  className="absolute top-0 left-0 bottom-0"
                  style={{ width: '4px', backgroundColor: stripeColor }}
                />

                <div
                  style={{
                    paddingLeft: 'var(--space-6)',
                    paddingRight: 'var(--space-5)',
                    paddingTop: 'var(--space-5)',
                    paddingBottom: 'var(--space-5)',
                  }}
                >
                  {/* Top row: account name + pin button */}
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <h3
                      className="truncate min-w-0"
                      style={{
                        color: 'var(--text-secondary)',
                        fontSize: 'var(--fs-body-sm)',
                        fontWeight: 'var(--fw-medium)',
                      }}
                    >
                      {account.name}
                    </h3>
                    <button
                      onClick={() => handlePin(account)}
                      className="p-1 -m-1 rounded transition-colors hover:opacity-80 cursor-pointer shrink-0"
                      style={{
                        color: account.isPinned
                          ? 'var(--accent)'
                          : 'var(--text-muted)',
                      }}
                      title={account.isPinned ? 'Unpin' : 'Pin'}
                      aria-label={
                        account.isPinned ? 'Unpin account' : 'Pin account'
                      }
                    >
                      <Star
                        size={15}
                        fill={account.isPinned ? 'var(--accent)' : 'none'}
                      />
                    </button>
                  </div>

                  {/* Balance - uses the .amount scale. Mono font, tabular nums,
                      tight mono letter-spacing for dense numeric readability. */}
                  <div
                    className="mb-4 flex items-baseline"
                    data-privacy-field
                  >
                    <span
                      className="amount amount-md"
                      style={{ color: dec(account.currentBalance).lt(0) ? 'var(--expense)' : 'var(--text)' }}
                    >
                      {formatAmount(
                        account.currentBalance,
                        settings.decimalSeparator,
                      )}
                    </span>
                    <span className="currency-code">{account.currency}</span>
                  </div>

                  {/* Actions - quiet at rest; delete turns red only on hover. */}
                  <div
                    className="flex items-center gap-1 pt-3 -mx-1.5"
                    style={{ borderTop: '1px solid var(--border)' }}
                  >
                    <Link to={`/transactions?account=${account.id}`} className="kk-text-action">
                      <List size={14} /> Transactions
                    </Link>
                    <Link to={`/accounts/${account.id}/edit`} className="kk-text-action">
                      <Pencil size={14} /> Edit
                    </Link>
                    <button
                      onClick={() => setCloseTarget(account)}
                      className="kk-icon-btn ml-auto"
                      aria-label={`Close ${account.name}`}
                      title="Close account (keeps its transactions)"
                      disabled={isSyncing}
                    >
                      <Archive size={14} />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(account)}
                      className="kk-icon-btn"
                      data-tone="danger"
                      aria-label={`Delete ${account.name}`}
                      title="Delete account"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Closed accounts - kept for their history, out of net worth. */}
      {closedAccounts.length > 0 && (
        <div className="mt-6">
          <button
            onClick={() => setShowClosed((v) => !v)}
            className="cursor-pointer mb-3"
            aria-expanded={showClosed}
            style={{
              color: 'var(--text-secondary)',
              fontSize: 'var(--fs-body-sm)',
              fontWeight: 'var(--fw-medium)',
            }}
          >
            {showClosed ? 'Hide' : 'Show'} closed accounts ({closedAccounts.length})
          </button>
          {showClosed && (
            <Card>
              <ul className="flex flex-col">
                {closedAccounts.map((account, i) => (
                  <li
                    key={account.id}
                    className="flex flex-wrap items-center gap-3 py-2"
                    style={i > 0 ? { borderTop: '1px solid var(--border)' } : undefined}
                  >
                    <div className="flex-1 min-w-0">
                      <p
                        className="truncate"
                        style={{ color: 'var(--text)', fontSize: 'var(--fs-body-sm)' }}
                      >
                        {account.name}
                      </p>
                      <p style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-caption)' }}>
                        Closed {formatClosedDate(account.closedAt)}
                        {!dec(account.currentBalance).eq(0) && (
                          <>
                            {' · '}
                            <span data-privacy-field>
                              {formatAmount(account.currentBalance, settings.decimalSeparator)}{' '}
                              {account.currency}
                            </span>{' '}
                            left at closing, not counted
                          </>
                        )}
                      </p>
                    </div>
                    <Link to={`/transactions?account=${account.id}`} className="kk-text-action">
                      <List size={14} /> Transactions
                    </Link>
                    <button
                      onClick={() => handleReopen(account)}
                      className="kk-text-action"
                    >
                      <ArchiveRestore size={14} /> Reopen
                    </button>
                    <button
                      onClick={() => setDeleteTarget(account)}
                      className="kk-icon-btn"
                      data-tone="danger"
                      aria-label={`Delete ${account.name}`}
                      title="Delete account"
                    >
                      <Trash2 size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {/* Close Confirmation Modal */}
      <Modal
        open={closeTarget !== null}
        onClose={() => { setCloseTarget(null); setCloseError(null); }}
        title="Close account?"
      >
        <div className="text-sm mb-4 flex flex-col gap-2" style={{ color: 'var(--text-muted)' }}>
          <p>
            <strong style={{ color: 'var(--text)' }}>{closeTarget?.name}</strong>{' '}
            leaves your accounts and net worth. All its transactions are
            kept, so your spending, budgets and reports stay as they are.
          </p>
          {closeTarget && !dec(closeTarget.currentBalance).eq(0) && (
            <p>
              It still shows{' '}
              <strong style={{ color: 'var(--text)' }} data-privacy-field>
                {formatAmount(closeTarget.currentBalance, settings.decimalSeparator)}{' '}
                {closeTarget.currency}
              </strong>
              . From today that amount stops counting in your net worth. If
              you moved it to another account, record or sync that transfer
              first.
            </p>
          )}
          {closeTarget && !closeTarget.isManual && (
            <p>
              Its bank link is removed and syncing stops. If no other account
              uses the same bank connection, Koinkat also cancels the consent
              at Enable Banking.
            </p>
          )}
          <p>You can reopen it later from Closed accounts.</p>
        </div>
        {closeError && (
          <p className="text-sm mb-4" style={{ color: 'var(--danger)' }}>
            {closeError}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button
            variant="ghost"
            onClick={() => { setCloseTarget(null); setCloseError(null); }}
          >
            Cancel
          </Button>
          <Button variant="primary" onClick={handleClose} disabled={closingAccount || isSyncing}>
            {closingAccount ? 'Closing...' : 'Close account'}
          </Button>
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={deleteTarget !== null}
        onClose={() => { setDeleteTarget(null); setDeleteError(null); }}
        title="Delete account?"
      >
        <p className="text-sm mb-4" style={{ color: 'var(--text-muted)' }}>
          Are you sure you want to delete <strong style={{ color: 'var(--text)' }}>{deleteTarget?.name}</strong>?
          All transactions in this account will be permanently deleted -
          including transfers to or from other accounts, whose balances will
          be adjusted accordingly. This cannot be undone.
        </p>
        {deleteError && (
          <p className="text-sm mb-4" style={{ color: 'var(--danger)' }}>
            {deleteError}
          </p>
        )}
        <div className="flex justify-end gap-3">
          <Button
            variant="ghost"
            onClick={() => { setDeleteTarget(null); setDeleteError(null); }}
          >
            Cancel
          </Button>
          <Button variant="danger" onClick={handleDelete} disabled={deletingAccount}>
            {deletingAccount ? 'Deleting...' : 'Delete'}
          </Button>
        </div>
      </Modal>
    </div>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────

/** `closed_at` is UTC `YYYY-MM-DD HH:MM:SS`; show it as a local date. */
function formatClosedDate(closedAt: string | null): string {
  if (!closedAt) return '';
  const d = new Date(`${closedAt.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime())
    ? closedAt.slice(0, 10)
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Short relative-time formatter for the "synced X ago" pill. Intentionally
 * coarse - we don't want second-by-second re-renders on the header.
 */
function formatRelativeTime(iso: string | null): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  const diff = Date.now() - then;
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const d = Math.floor(hr / 24);
  return `${d}d ago`;
}

/**
 * Sync freshness → semantic color. PSD2 rate limits cap syncing at ~4
 * requests per account per day, so "hours old" is the NORMAL state - an
 * amber dot after one hour read as a permanent low-grade warning. Tiers:
 *   <24h → success (as fresh as the pipeline gets)
 *   <72h → warning (worth a manual sync)
 *   ≥72h or never → muted (stale / unknown)
 */
function getSyncStatusColor(iso: string | null): string {
  if (!iso) return 'var(--text-muted)';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return 'var(--text-muted)';
  const diff = Date.now() - then;
  if (diff < 86_400_000) return 'var(--success)';
  if (diff < 259_200_000) return 'var(--warning)';
  return 'var(--text-muted)';
}

// ── "This month" pulse card ───────────────────────────────────────────────

const pulseLabelStyles = UPPERCASE_LABEL;

/**
 * Current-month spending snapshot: total spent, last month as a reference,
 * budget pace (when a budget covers this month), and the top categories.
 * All amounts stay Big-backed decimal strings; floats appear only as CSS
 * width geometry.
 */
function MonthPulseCard({
  preferredCurrency,
  decimalSeparator,
}: {
  preferredCurrency: string;
  decimalSeparator: string;
}) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;

  const [rows, setRows] = useState<CategoryBreakdownRow[]>([]);
  const [total, setTotal] = useState<string>('0.00');
  const [prevTotal, setPrevTotal] = useState<string | null>(null);
  const [budgetMonth, setBudgetMonth] = useState<{
    summary: PeriodSpendingSummary;
    currency: string;
  } | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Re-read after a sync, like the rest of the Dashboard.
  const dataVersion = useAppStore((s) => s.dataVersion);

  useEffect(() => {
    let cancelled = false;
    const prev = previousMonth(year, month);
    (async () => {
      const [current, previous, budget] = await Promise.all([
        categoryBreakdown({
          year,
          month,
          type: 'expense',
          preferredCurrency,
        }).catch(() => null),
        categoryBreakdown({
          year: prev.year,
          month: prev.month,
          type: 'expense',
          preferredCurrency,
        }).catch(() => null),
        // Single-period summary - the card shows one month, so computing
        // the full year via getYearlyBudgetData was 12x the needed work.
        budgetService.getBudgetPeriodForMonth(year, month).catch(() => null),
      ]);
      if (cancelled) return;
      if (current) {
        setRows(current.rows);
        setTotal(current.total);
      }
      setPrevTotal(previous ? previous.total : null);
      setBudgetMonth(budget);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [year, month, preferredCurrency, dataVersion]);

  if (!loaded) return null;

  const monthName = MONTH_NAMES[month - 1];
  const prevMonthName = MONTH_NAMES[(month + 10) % 12];
  // A mid-month total against a FULL previous month is only comparable in
  // one direction - flag when we're already past last month's total, and
  // otherwise show last month as a neutral reference figure.
  const overLastMonth =
    prevTotal !== null && dec(prevTotal).gt(0) && dec(total).gt(dec(prevTotal));
  const topRows = rows.slice(0, 3);

  // Budget pace (only when a budget covers the current month). Shared
  // helper keeps this math identical to the Budgets focused-month card.
  const pace = monthPace(budgetMonth?.summary.remaining ?? '0', now);

  return (
    <Card className="mb-8">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <p className="uppercase" style={pulseLabelStyles}>
          This month · {monthName}
        </p>
        <div className="flex items-center gap-4">
          <Link
            to={`/analysis?year=${year}&month=${month}&type=expense`}
            className="inline-flex items-center gap-1 hover:underline"
            style={{ color: 'var(--primary)', fontSize: 'var(--fs-body-sm)' }}
          >
            Full analysis <ArrowRight size={13} />
          </Link>
          <Link
            to="/budgets"
            className="inline-flex items-center gap-1 hover:underline"
            style={{ color: 'var(--primary)', fontSize: 'var(--fs-body-sm)' }}
          >
            Budget <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Spent so far + last-month reference */}
        <div>
          <p className="uppercase mb-2" style={pulseLabelStyles}>
            Spent so far
          </p>
          <div className="flex items-baseline" data-privacy-field>
            <span className="amount amount-lg" style={{ color: 'var(--expense)' }}>
              {formatAmount(total, decimalSeparator)}
            </span>
            <span className="currency-code">{preferredCurrency}</span>
          </div>
          {prevTotal !== null && dec(prevTotal).gt(0) && (
            <p
              className="mt-1 flex items-center gap-1.5"
              style={{
                color: overLastMonth ? 'var(--expense)' : 'var(--text-muted)',
                fontSize: 'var(--fs-body-sm)',
              }}
            >
              {overLastMonth ? (
                <>
                  <TrendingUp size={14} />
                  Already above all of {prevMonthName}:{' '}
                  <span data-privacy-field className="amount">
                    {formatAmount(prevTotal, decimalSeparator)} {preferredCurrency}
                  </span>
                </>
              ) : (
                <>
                  <TrendingDown size={14} />
                  {prevMonthName} total:{' '}
                  <span data-privacy-field>
                    {formatAmount(prevTotal, decimalSeparator)} {preferredCurrency}
                  </span>
                </>
              )}
            </p>
          )}
        </div>

        {/* Budget pace */}
        <div>
          <p className="uppercase mb-2" style={pulseLabelStyles}>
            Budget
          </p>
          {budgetMonth ? (
            <>
              <div
                className="flex items-baseline justify-between mb-1.5"
                style={{ fontSize: 'var(--fs-body-sm)' }}
              >
                <span className="amount" data-privacy-field style={{ color: 'var(--text)' }}>
                  {formatAmount(budgetMonth.summary.totalSpent, decimalSeparator)} /{' '}
                  {formatAmount(budgetMonth.summary.effectiveLimit, decimalSeparator)}{' '}
                  <span className="currency-code">{budgetMonth.currency}</span>
                </span>
                <span
                  style={{
                    color: getPercentageColor(budgetMonth.summary.percentUsed),
                    fontWeight: 'var(--fw-medium)',
                  }}
                >
                  {budgetMonth.summary.percentUsed.toFixed(0)}%
                </span>
              </div>
              {/* Meter with a "today" tick: spent-vs-time in one glance. */}
              <div className="mb-2 mt-1">
                <Meter
                  pct={budgetMonth.summary.percentUsed}
                  marker={pace.monthElapsedPct}
                  markerLabel={`Today - ${pace.monthElapsedPct.toFixed(0)}% of the month gone`}
                  label={`Spent ${budgetMonth.summary.percentUsed.toFixed(0)}% of this month's budget`}
                />
              </div>
              <p style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-body-sm)' }}>
                {pace.safePerDay ? (
                  <>
                    Safe to spend{' '}
                    <strong data-privacy-field style={{ color: 'var(--text)' }}>
                      {formatAmount(pace.safePerDay, decimalSeparator)} {budgetMonth.currency}
                    </strong>{' '}
                    per day until month end.
                  </>
                ) : (
                  <span style={{ color: 'var(--danger)' }}>
                    Over budget for {monthName}.
                  </span>
                )}
              </p>
            </>
          ) : (
            <p style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-body-sm)' }}>
              No budget covers {monthName}.{' '}
              <Link
                to="/budgets"
                className="hover:underline"
                style={{ color: 'var(--primary)' }}
              >
                Set a monthly limit
              </Link>{' '}
              to see your pace here.
            </p>
          )}
        </div>

        {/* Top categories */}
        <div>
          <p className="uppercase mb-2" style={pulseLabelStyles}>
            Top categories
          </p>
          {topRows.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: 'var(--fs-body-sm)' }}>
              Nothing spent yet this month.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {topRows.map((row, i) => (
                <div key={row.macroId ?? '__uncat__'} className="flex flex-col gap-1 min-w-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: categoricalColor(i) }}
                    />
                    <span
                      className="truncate flex-1"
                      style={{ color: 'var(--text)', fontSize: 'var(--fs-body-sm)' }}
                    >
                      {row.macroName}
                    </span>
                    <span
                      className="amount amount-sm shrink-0"
                      data-privacy-field
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {formatAmount(row.amount, decimalSeparator)}
                    </span>
                  </div>
                  {/* Share of this month's spending; clamped in the view
                      because a bar cannot draw a negative net. */}
                  <Meter pct={Math.max(0, row.percentage)} color={categoricalColor(i)} size="xs" label={`${row.macroName}: ${row.percentage.toFixed(0)}% of spending`} />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
