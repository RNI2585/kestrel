import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { OHLCV } from '@luxalgo/vela'
import {
  CLASS_COLOR,
  MarketEngine,
  changePct,
  pipSize,
  providerSymbol,
  type AssetClass,
  type Instrument,
  type QuoteUpdate,
} from './market'
import {
  STRATEGIES,
  defaultParams,
  indicatorReadings,
  marketCondition,
  matchStrategyToMarket,
  patchRisk,
  riskFor,
  runBotStep,
  type BotConfig,
  type BotIntent,
  type RiskSettings,
  type StrategyId,
} from './bot'
import {
  OPTION_MULTIPLIER,
  START_CASH,
  adjustCash,
  applyOptionOrder,
  applyOrder,
  applyShortOrder,
  expiredOptions,
  limitReached,
  maintenanceMargin,
  newCashFlow,
  optionsOf,
  portfolioEquity,
  shortsOf,
  startingPortfolio,
  type CashFlow,
  type Fill,
  type Holding,
  type IndicatorReading,
  type OptionContract,
  type OptionHolding,
  type OrderIntent,
  type OrderType,
  type Portfolio,
  type ShortHolding,
  type Side,
  type WorkingOrder,
  validExitLevels,
} from './trade'
import { optionContractLabel, optionIntrinsic, optionKey } from './options'
import { fetchOptionChain, optionMarkWithProvider, rememberChain } from './optionChain'
import { roundTrips, tradeStats } from './analytics'
import {
  PAPER_BROKER_ID,
  paperConnection,
  submitBrokerOrder,
  venueSymbol,
  type BrokerConnection,
} from './brokers'
import { clockTime, money, price as fmtPrice, signedPct, units } from './format'
import { exitForFill, exitHit, trailExit, type ExitBook } from './exits'
import {
  evaluateAlerts,
  loadAlerts,
  newAlert,
  parseAlerts,
  rearmAlert,
  saveAlerts,
  snoozeAlert,
  type AlertDirection,
  type PriceAlert,
} from './alerts'
import { fetchLiveQuotes } from './liveQuotes'
import {
  coinbaseSymbols,
  fetchAssetCatalog,
  krakenPairs,
  registerKrakenPairs,
} from './assetCatalog'
import { loadCatalogCache, saveCatalogCache } from './catalogStore'
import { fetchHistoricalCandles, isHistorySymbol, previousSessionClose } from './historicalBars'
import { MIN_VERIFIED_BARS, applyVerifiedHistory } from './verifiedHistory'
import {
  restoreVerifiedHistory,
  restoreVerifiedHistoryAsync,
  saveVerifiedHistory,
} from './verifiedHistoryStore'
import type { FeedHealth } from './feedHealth'
import {
  activateMockPlan,
  cancelSubscription as cancelSubscriptionState,
  loadSubscription,
  clearBillingReturn,
  openPaddleCheckout,
  readBillingReturn,
  openPaystackCheckout,
  saveSubscription,
  type BillingCycle,
  type BillingState,
  type CheckoutCompletion,
  type PaidPlanId,
} from './billing'
import {
  claimBilling,
  clearPendingBillingClaim,
  loadPendingBillingClaim,
  savePendingBillingClaim,
} from './billingClaim'
import { PLANS } from './plans'
import { matchFill, strategyRecords } from './match'
import {
  consecutiveLosses,
  checkBotEntry,
  entriesToday,
  evaluateRisk,
  newDayAnchor,
  rollDay,
  type DayAnchor,
  type RiskBlock,
} from './risk'
import { closedNote, marketState, quoteAgeLabel, quoteStale, quoteTimestamp } from './session'
import { noteOnce, type AuditEvent, type AuditKind } from './audit'
import type { EquityPoint } from './timeline'
import {
  changeLocalPassword,
  hasLocalAccount,
  roleForEmail,
  updateLocalAccountName,
  validEmail,
} from './auth'
import {
  clearProfile,
  loadProfile,
  loadSettings,
  parseSettings,
  saveProfile,
  saveSettings,
  type Profile,
  type Proposal,
  type Settings,
} from './settings'
import type { KestrelApi, ScriptStep } from './scripts'
import type { ChartPlan, ChartTrade, PlanLevel } from './chartPlan'
import {
  buildProposalReviews,
  deskIsGreen,
  reviewBlockReason,
  proposeExitLevels,
  reviewSummary,
  type AgentQuestionContext,
  type ProposalReview,
} from './agents'
import { prepareDeskBatch, type DeskProgress } from './deskBatch'
import {
  openReviewForSymbol,
  recordAgentOpinion,
  settleAgentExit,
  settleAgentOpinion,
} from './agentHistory'
import { fetchSentiment, type SentimentSnapshot } from './sentiment'
import {
  CHART_RANGES,
  DEFAULT_CHART_PREFS,
  STUDY_DEFS,
  loadChartPrefs,
  parseChartPrefs,
  saveChartPrefs,
  type ChartMode,
  type ChartPrefs,
  type ChartRangeId,
  type ChartStudies,
} from './chartPrefs'
import OverviewPanel from './components/OverviewPanel'
import Watchlist from './components/Watchlist'
import InstrumentPicker from './components/InstrumentPicker'
import VelaPriceChart from './components/VelaPriceChart'
import TradeTicket from './components/TradeTicket'
import PositionCard from './components/PositionCard'
import TradeCharts from './components/TradeCharts'
import AccountPanel from './components/AccountPanel'
import AlertsPanel from './components/AlertsPanel'
import TradeLog from './components/TradeLog'
import Positions, { type PositionRow } from './components/Positions'
import BotPanel from './components/BotPanel'
import Activity from './components/Activity'
import WorkingOrders from './components/WorkingOrders'
import Brokers from './components/Brokers'
import BacktestPanel from './components/BacktestPanel'
import ScriptsPanel from './components/ScriptsPanel'
import PynecorePanel from './components/PynecorePanel'
import ScanPanel from './components/ScanPanel'
import StrategiesTab from './components/StrategiesTab'
import PerformanceChart from './components/PerformanceChart'
import DeskLog from './components/DeskLog'
import Proposals from './components/Proposals'
import AgentsPanel from './components/AgentsPanel'
import SettingsView from './components/SettingsView'
import AdminPanel from './components/AdminPanel'
import LoginScreen from './components/LoginScreen'
import Topbar from './components/Topbar'
import {
  loadExtraStocks,
  loadFavorites,
  parseExtraStocks,
  parseFavorites,
  saveExtraStocks,
  saveFavorites,
  toggleFavorite,
  type SavedStock,
} from './watchlistStore'
import CommandPalette, { type Command } from './components/CommandPalette'
import AnalyticsPanel from './components/AnalyticsPanel'
import RiskPanel from './components/RiskPanel'
import Reconciliation from './components/Reconciliation'
import DeskSyncPanel from './components/DeskSyncPanel'
import {
  MAX_BACKUP_SIZE,
  SCHEMA_VERSION,
  acknowledgeStorageConflict,
  deskStorageKey,
  loadState,
  parseState,
  saveDesk,
  withoutSecrets,
  type StoredState,
} from './storage'
import { catchUp, humanSpan, requestWakeLock, TICK_MS } from './scheduler'
import { loadDeskSync, pushDeskSync, saveDeskSync } from './deskSync'
import { startBridgeStream, startCoinbaseStream, type StreamStatus } from './quoteStream'
import { startYahooStream } from './yahooStream'
import {
  loadBrokerReconciliation,
  saveBrokerReconciliation,
  type BrokerReconciliationState,
} from './brokerReconciliation'

const MAX_SPARKLINE_STOCKS = 40
interface BackupExtras {
  settings?: Settings
  alerts?: PriceAlert[]
  favorites?: string[]
  stocks?: SavedStock[]
  chart?: ChartPrefs
}
/** An accepted broker order stops reserving risk capacity after this long. */
const BROKER_RESERVATION_TTL_MS = 10 * 60 * 1000
/** A rejected attached exit is retried after this pause instead of every quote. */
const BROKER_EXIT_RETRY_MS = 60_000

/** Best-effort desktop notification; the desk log is the source of truth. */
function notifyPriceAlert(alert: PriceAlert): void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    new Notification(`RAHADESK · ${alert.symbol}`, {
      body: `Price crossed ${alert.direction === 'above' ? 'above' : 'below'} ${alert.price}.`,
    })
  } catch {
    // notifications are a convenience, never a requirement
  }
}

type ViewId =
  | 'overview'
  | 'trade'
  | 'markets'
  | 'scan'
  | 'strategies'
  | 'trades'
  | 'bot'
  | 'agents'
  | 'scripts'
  | 'brokers'
  | 'settings'
  | 'admin'

const VIEWS: {
  id: ViewId
  label: string
  short: string
  hint: string
  adminOnly?: boolean
}[] = [
  {
    id: 'overview',
    label: 'Overview',
    short: 'Overview',
    hint: 'P&L, win rate and recent activity',
  },
  { id: 'trade', label: 'Desk', short: 'Desk', hint: 'Chart & ticket' },
  { id: 'markets', label: 'Markets', short: 'Markets', hint: 'Quotes & watchlist' },
  { id: 'scan', label: 'Scan', short: 'Scan', hint: 'Ranked signals' },
  { id: 'strategies', label: 'Strategies', short: 'Models', hint: 'Models & indicators' },
  { id: 'trades', label: 'Trades', short: 'Trades', hint: 'Positions & fills' },
  { id: 'bot', label: 'Test lab', short: 'Test', hint: 'Strategy & backtest' },
  { id: 'agents', label: 'Agents', short: 'Agents', hint: 'Five-agent review' },
  { id: 'scripts', label: 'Scripts', short: 'Scripts', hint: 'Chart or plain English' },
  { id: 'brokers', label: 'Brokers', short: 'Brokers', hint: 'Venues & keys' },
  { id: 'settings', label: 'Setup', short: 'Setup', hint: 'Profile & approvals' },
  {
    id: 'admin',
    label: 'Admin',
    short: 'Admin',
    hint: 'Local accounts & OAuth',
    adminOnly: true,
  },
]

/** The four views that stay one tap away on a phone; everything else lives under More. */
const MOBILE_PRIMARY_IDS: ViewId[] = ['overview', 'trade', 'markets', 'trades']

/** Keep the desktop rail to the daily workflow and fold research/admin under More. */
const DESKTOP_PRIMARY_IDS: ViewId[] = ['overview', 'trade', 'markets', 'trades', 'bot']
const DESKTOP_NAV_GROUPS: { label: string; ids: ViewId[] }[] = [
  { label: 'Research', ids: ['scan', 'strategies', 'agents', 'scripts'] },
  { label: 'Account', ids: ['brokers', 'settings', 'admin'] },
]

/** One compact stroke icon per tab, drawn to match the rest of the chrome. */
const DOCK_ICONS: Record<ViewId, ReactNode> = {
  overview: (
    <>
      <path d="m3 11 9-7 9 7" />
      <path d="M5 10v10h14V10" />
    </>
  ),
  trade: <polyline points="3 13 7 13 10 5.5 14 18.5 17 11 21 11" />,
  markets: (
    <>
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h10" />
      <circle cx="18" cy="18" r="2" />
    </>
  ),
  strategies: (
    <>
      <circle cx="12" cy="12" r="8.4" />
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3.6v2.2" />
      <path d="M12 18.2v2.2" />
    </>
  ),
  scan: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  trades: (
    <>
      <path d="M4 20V11" />
      <path d="M10 20V4" />
      <path d="M16 20v-6" />
      <path d="M22 20H2" />
    </>
  ),
  bot: (
    <>
      <path d="M9 3h6" />
      <path d="M10 3v5l-4.7 7.8A3 3 0 0 0 7.9 21h8.2a3 3 0 0 0 2.6-5.2L14 8V3" />
      <path d="M7.6 15h8.8" />
    </>
  ),
  agents: (
    <>
      <circle cx="12" cy="5.5" r="2.2" />
      <circle cx="5" cy="15.5" r="2.2" />
      <circle cx="19" cy="15.5" r="2.2" />
      <path d="M12 7.7v4.1" />
      <path d="m10.4 11.1-3.9 2.6" />
      <path d="m13.6 11.1 3.9 2.6" />
    </>
  ),
  scripts: (
    <>
      <path d="m8.5 8-4.5 4 4.5 4" />
      <path d="m15.5 8 4.5 4-4.5 4" />
    </>
  ),
  brokers: (
    <>
      <path d="M9 3v6" />
      <path d="M15 3v6" />
      <path d="M6 9h12v3a6 6 0 0 1-12 0V9Z" />
      <path d="M12 18v3" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h9" />
      <path d="M19 7h1" />
      <circle cx="15.5" cy="7" r="2.2" />
      <path d="M4 17h1" />
      <path d="M11 17h9" />
      <circle cx="8.5" cy="17" r="2.2" />
    </>
  ),
  admin: (
    <>
      <path d="M12 3 4.5 6v5.2c0 4.4 3.1 8.2 7.5 9.8 4.4-1.6 7.5-5.4 7.5-9.8V6L12 3Z" />
      <path d="M9.5 12.2 11.3 14l3.7-4" />
    </>
  ),
}

const MORE_ICON: ReactNode = (
  <>
    <circle cx="5" cy="12" r="1.5" />
    <circle cx="12" cy="12" r="1.5" />
    <circle cx="19" cy="12" r="1.5" />
  </>
)

export default function App() {
  const engineRef = useRef<MarketEngine | null>(null)
  if (!engineRef.current) {
    const next = new MarketEngine()
    for (const stock of loadExtraStocks()) next.addStock(stock.symbol, stock.name)
    engineRef.current = next
  }
  const engine = engineRef.current
  const [compactNav, setCompactNav] = useState(
    () =>
      typeof window !== 'undefined' && window.matchMedia?.('(max-width: 960px)').matches === true,
  )
  const [dockMoreOpen, setDockMoreOpen] = useState(false)

  useEffect(() => {
    const query = window.matchMedia?.('(max-width: 960px)')
    if (!query) return
    const sync = () => setCompactNav(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    if (!dockMoreOpen) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDockMoreOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [dockMoreOpen])

  useEffect(() => {
    if (!compactNav) setDockMoreOpen(false)
  }, [compactNav])

  const [initial] = useState(loadState)
  const [initialPendingBroker] = useState(loadBrokerReconciliation)
  const [pendingBroker, setPendingBroker] =
    useState<BrokerReconciliationState>(initialPendingBroker)
  const [storageWarning, setStorageWarning] = useState(false)
  const [storageConflict, setStorageConflict] = useState(false)
  const [portfolio, setPortfolio] = useState<Portfolio>(initial.portfolio)
  const portfolioRef = useRef(portfolio)
  const heldSymbolsKey = Object.keys(portfolio.holdings).sort().join(',')
  const [flows, setFlows] = useState<CashFlow[]>(initial.flows)
  const [fills, setFills] = useState<Fill[]>(initial.fills)
  const [tradeHistory, setTradeHistory] = useState<Fill[]>(initial.history)
  const [auditLog, setAuditLog] = useState<AuditEvent[]>(initial.audit)
  const auditRef = useRef(auditLog)
  const [governor, setGovernor] = useState<DayAnchor>(initial.governor)
  const governorRef = useRef(governor)
  /** Latest risk verdict and day anchor, refreshed every render for the scan loop. */
  const riskBlocksRef = useRef<RiskBlock[]>([])
  const dayAnchorRef = useRef<DayAnchor>(initial.governor)
  const [bot, setBot] = useState<BotConfig>(initial.bot)
  const botRef = useRef(bot)
  const cooldownsRef = useRef<Record<string, number>>({})
  const tickRef = useRef(0)

  const [orders, setOrders] = useState<WorkingOrder[]>(initial.orders)
  const ordersRef = useRef(orders)
  const [exits, setExits] = useState<ExitBook>(initial.exits)
  const exitsRef = useRef(exits)
  const [equitySeries, setEquitySeries] = useState<EquityPoint[]>(initial.equity)
  /** What the last live quote pull returned, so the header can say what is real. */
  const [quoteFeed, setQuoteFeed] = useState<{
    at: number
    live: number
    sources: { name: string; detail: string; at?: number }[]
    failed: string[]
  }>({ at: 0, live: 0, sources: [], failed: [] })
  const [feedNonce, setFeedNonce] = useState(0)
  const [catalogRefresh, setCatalogRefresh] = useState(0)
  const [catalogStatus, setCatalogStatus] = useState<{
    at: number
    added: number
    sources: { name: string; detail: string }[]
    failed: string[]
    loading?: boolean
  }>({ at: 0, added: 0, sources: [], failed: [] })
  const [brokers, setBrokers] = useState<BrokerConnection[]>(initial.brokers)
  const brokersRef = useRef(brokers)
  const [activeBroker, setActiveBroker] = useState<string>(initial.activeBroker)
  const activeBrokerRef = useRef(activeBroker)
  const routingRef = useRef(false)
  const pendingBrokerExitsRef = useRef(
    new Set(initialPendingBroker.exits.map((entry) => entry.symbol)),
  )
  const noVenueExitWarningRef = useRef(new Set<string>())
  const brokerExitRetryAtRef = useRef(new Map<string, number>())
  const [routes, setRoutes] = useState<Partial<Record<AssetClass, string>>>(initial.routes)
  const routesRef = useRef(routes)

  const savedChart = useMemo(loadChartPrefs, [])
  const [selected, setSelected] = useState(savedChart.symbol)
  const selectedRef = useRef(selected)
  const selectedInstrument = engine.get(selected)
  const instrumentCount = engine.instruments.length
  const [filter, setFilter] = useState<AssetClass | 'All'>('All')
  const [favorites, setFavorites] = useState<string[]>(loadFavorites)
  const toggleWatchFavorite = useCallback((symbol: string) => {
    setFavorites((current) => {
      const next = toggleFavorite(current, symbol)
      saveFavorites(next)
      return next
    })
  }, [])
  const [range, setRange] = useState<ChartRangeId>(savedChart.range)
  const [chartMode, setChartMode] = useState<ChartMode>(savedChart.mode)
  const [chartStudies, setChartStudies] = useState<ChartStudies>(savedChart.studies)
  const [chartDrawTools, setChartDrawTools] = useState(Boolean(savedChart.drawTools))
  const [chartPick, setChartPick] = useState<{ price: number; at: number } | null>(null)
  const [historicalBars, setHistoricalBars] = useState<{
    symbol: string
    range: ChartRangeId
    bars: OHLCV[]
    source: string
    timeframe: string
  } | null>(null)
  const [historyHydration, setHistoryHydration] = useState({
    running: false,
    verified: 0,
    total: 0,
  })
  const [view, setView] = useState<ViewId>('overview')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [navMoreOpen, setNavMoreOpen] = useState(false)
  const [planLevels, setPlanLevels] = useState<{ symbol: string; levels: PlanLevel[] } | null>(null)
  const [now, setNow] = useState(Date.now())
  const mainRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    // A saved catalog symbol is not in the engine until the directory loads.
    // Wait for that pass before replacing an unknown selection with the default.
    if (engine.get(selected) || catalogStatus.at === 0 || catalogStatus.loading) return
    setSelected(engine.instruments[0]?.symbol ?? DEFAULT_CHART_PREFS.symbol)
  }, [engine, selected, catalogStatus.at, catalogStatus.loading])

  // A reload should not re-download every daily series before the bot can scan.
  // Re-run when the catalog adds saved symbols so their stored series apply too.
  useEffect(() => {
    if (instrumentCount === 0) return
    if (restoreVerifiedHistory(engine) > 0) setNow(Date.now())
    let cancelled = false
    void restoreVerifiedHistoryAsync(engine).then((restored) => {
      if (!cancelled && restored > 0) setNow(Date.now())
    })
    return () => {
      cancelled = true
    }
  }, [engine, instrumentCount])

  // Watchlist stock sparklines should show NYSE daily bars, not the simulated tape.
  // Keep this bounded: the catalog can hold thousands of stocks and a reload
  // must not turn into thousands of sequential provider requests.
  useEffect(() => {
    const controller = new AbortController()
    const stocks = engine.instruments
      .filter((instrument) => instrument.cls === 'Stocks' && !instrument.historyVerified)
      .sort((a, b) => (a.catalogRank ?? -1) - (b.catalogRank ?? -1))
      .slice(0, MAX_SPARKLINE_STOCKS)
    if (stocks.length === 0) return () => controller.abort()

    void (async () => {
      for (const instrument of stocks) {
        const result = await fetchHistoricalCandles(instrument.symbol, '1M', controller.signal)
        if (controller.signal.aborted) return
        if (result && applyVerifiedHistory(instrument, result)) {
          saveVerifiedHistory(instrument, result)
        }
        await new Promise((resolve) => window.setTimeout(resolve, 200))
      }
      if (!controller.signal.aborted) setNow(Date.now())
    })()

    return () => controller.abort()
  }, [engine, instrumentCount])

  useEffect(() => {
    saveChartPrefs({
      symbol: selected,
      range,
      mode: chartMode,
      studies: chartStudies,
      drawTools: chartDrawTools,
    })
  }, [selected, range, chartMode, chartStudies, chartDrawTools])

  const addStockSymbol = useCallback(
    (raw: string): string | null => {
      const symbol = raw.trim().toUpperCase()
      if (!/^[A-Z]{1,6}$/.test(symbol)) return 'Use a 1–6 letter ticker.'
      if (engine.get(symbol)) return 'That symbol is already on the watchlist.'
      const instrument = engine.addStock(symbol)
      if (!instrument) return 'Could not add that symbol.'
      const saved = loadExtraStocks().filter((stock) => stock.symbol !== symbol)
      saveExtraStocks([...saved, { symbol, name: instrument.name }])
      setSelected(symbol)
      setNow(Date.now())
      void fetchHistoricalCandles(symbol, '1M').then((result) => {
        if (result && applyVerifiedHistory(instrument, result)) {
          saveVerifiedHistory(instrument, result)
          setNow(Date.now())
        }
      })
      return null
    },
    [engine],
  )

  useEffect(() => {
    let cancelled = false
    if (!isHistorySymbol(selected)) {
      setHistoricalBars(null)
      return
    }
    setHistoricalBars(null)
    const controller = new AbortController()
    void fetchHistoricalCandles(selected, range, controller.signal).then((result) => {
      if (cancelled) return
      if (result && result.bars.length > 1) {
        const instrument = selectedInstrument
        const last = result.bars[result.bars.length - 1]
        const previous = result.bars[result.bars.length - 2]
        if (instrument && last && !instrument.live) {
          // No provider snapshot has arrived yet. Anchor the simulated tape to
          // the real last close so the header and chart cannot quote two prices.
          instrument.price = last.close
          instrument.prevClose = previousSessionClose(result.bars) ?? previous?.close ?? last.open
          instrument.prevCloseKnown = true
          instrument.base = last.close
        }
        if (
          result.quote &&
          instrument &&
          (!instrument.live || instrument.quoteKind === 'snapshot') &&
          (!instrument.source?.startsWith('NYSE') || result.quote.source.startsWith('NYSE'))
        ) {
          engine.applyLive({ [selected]: result.quote })
        }
        if (
          instrument &&
          result.timeframe === '1D' &&
          result.bars.length >= MIN_VERIFIED_BARS &&
          applyVerifiedHistory(instrument, result)
        ) {
          saveVerifiedHistory(instrument, result)
        }
      }
      setHistoricalBars(
        result && result.bars.length > 1 ? { symbol: selected, range, ...result } : null,
      )
    })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [engine, selected, range, selectedInstrument])

  // A Yahoo snapshot is a real quote, not a stream. Refresh the visible market
  // once a minute so its header does not freeze at the price it loaded with.
  useEffect(() => {
    if (!isHistorySymbol(selected) || selectedInstrument?.cls === 'Crypto') return
    const id = window.setInterval(() => {
      void fetchHistoricalCandles(selected, range).then((result) => {
        const instrument = engine.get(selected)
        if (
          result?.quote &&
          instrument &&
          (!instrument.live || instrument.quoteKind === 'snapshot') &&
          (!instrument.source?.startsWith('NYSE') || result.quote.source.startsWith('NYSE'))
        ) {
          engine.applyLive({ [selected]: result.quote })
          setNow(Date.now())
        }
      })
    }, 60_000)
    return () => window.clearInterval(id)
  }, [engine, selected, range, selectedInstrument])

  // Bot scans need verified closes for every market, not just the visible
  // chart. Hydrate them sequentially when the bot starts so a burst of provider
  // requests cannot trip Yahoo's rate limit.
  useEffect(() => {
    if (!bot.running) return
    let cancelled = false
    const controller = new AbortController()
    const candidates = engine.instruments
      .filter((instrument) => isHistorySymbol(instrument.symbol) && !instrument.historyVerified)
      .sort((a, b) => {
        const priority = (ins: Instrument) =>
          portfolioRef.current.holdings[ins.symbol]
            ? 0
            : ins.symbol === selectedRef.current
              ? 1
              : marketState(ins.cls) === 'open'
                ? 2
                : ins.catalogRank === undefined
                  ? 3
                  : 4
        return priority(a) - priority(b) || (a.catalogRank ?? 10_000) - (b.catalogRank ?? 10_000)
      })
    const quota: Record<AssetClass, number> = {
      Stocks: 80,
      Crypto: 80,
      Metals: 4,
      Fx: 4,
      Energy: 4,
    }
    const used: Record<AssetClass, number> = { Stocks: 0, Crypto: 0, Metals: 0, Fx: 0, Energy: 0 }
    const targets = candidates.filter((instrument) => {
      if (used[instrument.cls] >= quota[instrument.cls]) return false
      used[instrument.cls] += 1
      return true
    })
    const alreadyVerified = engine.instruments.filter(
      (instrument) => isHistorySymbol(instrument.symbol) && instrument.historyVerified,
    ).length
    const total = alreadyVerified + targets.length
    if (targets.length === 0) {
      setHistoryHydration({ running: false, verified: total, total })
      return
    }
    setHistoryHydration({ running: true, verified: alreadyVerified, total })
    void (async () => {
      let verified = alreadyVerified
      for (const instrument of targets) {
        if (cancelled) return
        const result = await fetchHistoricalCandles(instrument.symbol, '1M', controller.signal)
        if (cancelled) return
        if (result && applyVerifiedHistory(instrument, result)) {
          saveVerifiedHistory(instrument, result)
          if (
            result.quote &&
            (!instrument.live || instrument.quoteKind === 'snapshot') &&
            (!instrument.source?.startsWith('NYSE') || result.quote.source.startsWith('NYSE'))
          ) {
            engine.applyLive({ [instrument.symbol]: result.quote })
          }
          verified += 1
          setNow(Date.now())
        }
        setHistoryHydration({ running: true, verified, total })
        await new Promise((resolve) => window.setTimeout(resolve, 350))
      }
      if (cancelled) return
      setHistoryHydration({ running: false, verified, total })
      setNow(Date.now())
    })()
    return () => {
      cancelled = true
      controller.abort()
      setHistoryHydration((state) => (state.running ? { ...state, running: false } : state))
    }
  }, [bot.running, engine, catalogStatus.at])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setPaletteOpen((open) => !open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const [profile, setProfile] = useState<Profile | null>(() => {
    const saved = loadProfile()
    if (saved?.provider === 'password' && !hasLocalAccount(saved.email)) return null
    return saved
  })
  const isAdmin = useMemo(() => {
    if (!profile) return false
    if (profile.provider === 'password') return roleForEmail(profile.email) === 'admin'
    return profile.role === 'admin'
  }, [profile])
  const displayProfile = useMemo(
    () =>
      profile ? { ...profile, role: isAdmin ? ('admin' as const) : ('trader' as const) } : null,
    [profile, isAdmin],
  )
  useEffect(() => {
    if (view === 'admin' && !isAdmin) setView('trade')
  }, [view, isAdmin])
  const [subscription, setSubscription] = useState<BillingState>(loadSubscription)
  const [billingNotice, setBillingNotice] = useState('')
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const settingsRef = useRef(settings)
  const [proposals, setProposals] = useState<Proposal[]>([])
  const [botActivity, setBotActivity] = useState<DeskProgress[]>([])
  const [sentimentBySymbol, setSentimentBySymbol] = useState<Record<string, SentimentSnapshot>>({})
  const proposalsRef = useRef(proposals)
  const [alerts, setAlerts] = useState<PriceAlert[]>(loadAlerts)
  const alertsRef = useRef(alerts)
  const approvingProposalIdsRef = useRef(new Set<string>())
  const approvalReservationsRef = useRef(
    new Map<
      string,
      {
        assetClass: AssetClass
        symbol: string
        notional: number
        opensPosition: boolean
        expiresAt: number
      }
    >(
      initialPendingBroker.reservations.map((entry) => [
        entry.id,
        {
          assetClass: entry.assetClass,
          symbol: entry.symbol,
          notional: entry.notional,
          opensPosition: entry.opensPosition,
          expiresAt: entry.expiresAt,
        },
      ]),
    ),
  )
  const persistPendingBroker = useCallback(() => {
    const next: BrokerReconciliationState = {
      exits: [...pendingBrokerExitsRef.current].map((symbol) => ({ symbol, at: Date.now() })),
      reservations: [...approvalReservationsRef.current.entries()].map(([id, entry]) => ({
        id,
        ...entry,
        at: Date.now(),
      })),
    }
    saveBrokerReconciliation(next)
    setPendingBroker(next)
  }, [])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === deskStorageKey() || event.key === null) {
        setStorageConflict(true)
        setStorageWarning(true)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Pull the venue directories once, then let the normal quote poller fill
  // every listed symbol. The desk keeps all of them in the watchlist while the
  // UI shows a searchable window into the catalog.
  useEffect(() => {
    let cancelled = false
    const cached = loadCatalogCache()
    if (cached) {
      const added = engine.addCatalog(cached.assets)
      registerKrakenPairs(cached.krakenPairs)
      setCatalogStatus({
        at: cached.at,
        added,
        sources: cached.sources,
        failed: cached.failed,
        loading: cached.stale,
      })
    }
    if (cached && !cached.stale && catalogRefresh === 0) return
    setCatalogStatus((state) => ({ ...state, loading: true }))
    void fetchAssetCatalog().then((result) => {
      if (cancelled) return
      const added = engine.addCatalog(result.assets)
      if (result.assets.length > 0) {
        // Cache partial directories too: they give the next reload a usable
        // desk immediately, and `failed` marks the cache stale for a retry.
        saveCatalogCache(result.assets, result.sources, result.failed, Date.now(), krakenPairs())
      }
      if (cached && result.assets.length === 0) {
        setCatalogStatus({
          at: cached.at,
          added,
          sources: cached.sources,
          failed: result.failed,
          loading: false,
        })
      } else {
        setCatalogStatus({
          at: Date.now(),
          added,
          sources: result.sources,
          failed: result.failed,
          loading: false,
        })
      }
      if (added > 0) {
        setNow(Date.now())
        setFeedNonce((n) => n + 1)
      }
    })
    return () => {
      cancelled = true
    }
  }, [engine, catalogRefresh])

  // Live quotes: crypto from Coinbase, spot metals from gold-api, the daily FX
  // fix from open.er-api, stocks from NYSE and energy from Yahoo. Markets with
  // no provider quote keep the simulated tape and are labelled as such.
  useEffect(() => {
    let cancelled = false
    const pull = async () => {
      const snapshot = await fetchLiveQuotes()
      if (cancelled) return
      const applied = engine.applyLive(snapshot.quotes)
      setQuoteFeed({
        at: snapshot.at,
        live: applied,
        sources: snapshot.sources,
        failed: snapshot.failed,
      })
      if (applied > 0) setNow(Date.now())
    }
    void pull()
    const id = window.setInterval(() => void pull(), 60_000)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
  }, [engine, feedNonce])

  // A real stream sits in front of that poll: Coinbase's public ticker socket
  // pushes crypto as it trades, and an SSE bridge you run yourself can replace
  // the delayed provider snapshots with streaming quotes.
  const [streamStatus, setStreamStatus] = useState<StreamStatus>({
    state: 'idle',
    detail: 'Not connected yet',
    at: 0,
  })
  const [bridgeStatus, setBridgeStatus] = useState<StreamStatus>({
    state: 'idle',
    detail: 'No bridge configured',
    at: 0,
  })
  const [equityStatus, setEquityStatus] = useState<StreamStatus>({
    state: 'idle',
    detail: 'Not connected yet',
    at: 0,
  })
  /** Quotes that arrived between two flushes, applied in one batch. */
  const pendingQuotesRef = useRef<Record<string, QuoteUpdate>>({})

  useEffect(() => {
    const push = (quotes: Record<string, QuoteUpdate>) => {
      Object.assign(pendingQuotesRef.current, quotes)
    }
    const listed = coinbaseSymbols()
    const available = new Set(
      listed.length > 0
        ? listed
        : engine.instruments
            .filter((instrument) => instrument.cls === 'Crypto' && instrument.source === 'Coinbase')
            .map((instrument) => instrument.providerSymbol ?? providerSymbol(instrument.symbol)),
    )
    // Keep the selected market and open positions in the stream even when they
    // fall outside the first page of the catalog. The sorted key keeps the
    // effect from reconnecting when only quantities change.
    const heldSymbols = heldSymbolsKey ? heldSymbolsKey.split(',') : []
    const preferred = [selected, ...heldSymbols]
      .map((symbol) => providerSymbol(symbol))
      .filter((symbol) => available.has(symbol))
    const streamSymbols = [...new Set([...preferred, ...available])].slice(0, 80)
    const stopSocket = startCoinbaseStream(streamSymbols, {
      onQuotes: push,
      onStatus: setStreamStatus,
    })
    const bridgeUrl = settings.streamUrl.trim()
    const stopBridge = bridgeUrl
      ? startBridgeStream(bridgeUrl, {
          onQuotes: push,
          onStatus: setBridgeStatus,
        })
      : () => {}
    const preferredDesk = [selected, ...heldSymbols]
    const equitySymbols = [
      ...new Set([
        ...preferredDesk,
        ...engine.instruments
          .filter((instrument) => instrument.cls === 'Stocks' || instrument.cls === 'Energy')
          .sort((a, b) => (a.catalogRank ?? -1) - (b.catalogRank ?? -1))
          .map((instrument) => instrument.symbol),
      ]),
    ].slice(0, 200)
    const stopEquity = startYahooStream(equitySymbols, {
      onQuotes: push,
      onStatus: setEquityStatus,
    })
    return () => {
      stopSocket()
      stopBridge()
      stopEquity()
    }
  }, [settings.streamUrl, feedNonce, engine.instruments, selected, heldSymbolsKey])

  // Held option marks use the same provider chain as the ticket. Fetching the
  // exact expiry keeps portfolio equity from drifting onto the model.
  const optionHoldingsKey = Object.values(optionsOf(portfolio))
    .filter((holding) => holding.expiry > Date.now())
    .filter((holding) => engine.get(holding.underlying)?.cls === 'Stocks')
    .map((holding) => `${holding.underlying}|${holding.expiry}`)
    .filter((value, index, all) => all.indexOf(value) === index)
    .sort()
    .slice(0, 6)
    .join(',')
  useEffect(() => {
    if (!optionHoldingsKey) return
    const controller = new AbortController()
    const pull = () => {
      for (const key of optionHoldingsKey.split(',')) {
        const [underlying, expiry] = key.split('|')
        void fetchOptionChain(underlying, Number(expiry), controller.signal)
          .then((chain) => {
            if (chain) rememberChain(chain)
          })
          .catch(() => {})
      }
    }
    pull()
    const id = window.setInterval(pull, 4 * 60_000)
    return () => {
      controller.abort()
      window.clearInterval(id)
    }
  }, [engine, optionHoldingsKey])

  // Applied on a short clock rather than per frame, so a busy tape cannot
  // cause a render per trade.
  useEffect(() => {
    const id = window.setInterval(() => {
      const batch = pendingQuotesRef.current
      if (Object.keys(batch).length === 0) return
      pendingQuotesRef.current = {}
      if (engine.applyLive(batch) > 0) setNow(Date.now())
    }, 250)
    return () => window.clearInterval(id)
  }, [engine])

  useEffect(() => {
    botRef.current = bot
  }, [bot])

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  // The visible fills only keep the newest 160. Every fill is also appended to
  // the trade archive by id, so round trips survive long after they scroll out
  // of the activity feed and across reloads.
  useEffect(() => {
    if (fills.length === 0) return
    setTradeHistory((prev) => {
      const seen = new Set(prev.map((f) => f.id))
      const fresh = fills.filter((f) => !seen.has(f.id))
      return fresh.length === 0 ? prev : [...fresh, ...prev].slice(0, 1200)
    })
  }, [fills])

  useEffect(() => {
    proposalsRef.current = proposals
  }, [proposals])

  const sentimentRef = useRef<Record<string, SentimentSnapshot>>(sentimentBySymbol)
  useEffect(() => {
    sentimentRef.current = sentimentBySymbol
  }, [sentimentBySymbol])

  useEffect(() => {
    if (!selected) return
    const controller = new AbortController()
    void fetchSentiment(selected, { signal: controller.signal }).then((snapshot) => {
      if (!snapshot || controller.signal.aborted) return
      setSentimentBySymbol((prev) =>
        prev[snapshot.symbol]?.fetchedAt === snapshot.fetchedAt
          ? prev
          : { ...prev, [snapshot.symbol]: snapshot },
      )
    })
    return () => controller.abort()
  }, [selected])

  useEffect(() => {
    alertsRef.current = alerts
    saveAlerts(alerts)
  }, [alerts])

  const pushBotActivity = useCallback((event: DeskProgress) => {
    setBotActivity((prev) => [...prev, event].slice(-24))
  }, [])

  /** Turns a bot intent into a fully reviewed proposal. */
  const proposalForIntent = useCallback(
    (intent: BotIntent, i: number): Proposal => {
      const strategy = intent.strategy ?? botRef.current.strategy
      const risk = riskFor(botRef.current, strategy)
      const instrument = engine.get(intent.symbol)
      const exits = instrument
        ? proposeExitLevels({
            side: intent.side,
            entry: intent.price,
            instrument,
            risk,
            strategyName: STRATEGIES.find((item) => item.id === strategy)?.name,
          })
        : {
            stopLoss:
              intent.side === 'buy'
                ? intent.price * (1 - risk.stopLossPct / 100)
                : intent.price * (1 + risk.stopLossPct / 100),
            takeProfit:
              intent.side === 'buy'
                ? intent.price * (1 + risk.takeProfitPct / 100)
                : intent.price * (1 - risk.takeProfitPct / 100),
            rr: risk.takeProfitPct / risk.stopLossPct,
          }
      const equity = portfolioEquity(
        portfolioRef.current,
        (symbol) => engine.get(symbol)?.price,
        (contract) => {
          const underlying = engine.get(contract.underlying)
          return underlying ? optionMarkWithProvider(contract, underlying.price, underlying.vol) : 0
        },
      )
      const riskBudget = (equity * risk.riskPct) / 100
      const make = (levels: { stopLoss: number; takeProfit: number; rr: number }): Proposal => {
        const stopDistance = Math.abs(intent.price - levels.stopLoss)
        const qty = stopDistance > 0 ? Math.min(intent.qty, riskBudget / stopDistance) : intent.qty
        const proposal: Proposal = {
          id: `prop-${Date.now()}-${i}-${intent.symbol}`,
          ts: Date.now(),
          symbol: intent.symbol,
          side: intent.side,
          qty,
          price: intent.price,
          reason: intent.reason,
          status: 'pending',
          strategy,
          regime: intent.regime,
          indicators: intent.indicators,
          stopLoss: levels.stopLoss,
          takeProfit: levels.takeProfit,
          rr: levels.rr,
        }
        proposal.reviews = buildProposalReviews(proposal, {
          instruments: engine.instruments,
          portfolio: portfolioRef.current,
          equity,
          risk,
          mandates: settingsRef.current.mandates,
          sentiment: sentimentRef.current[intent.symbol] ?? null,
        })
        return proposal
      }

      const first = make(exits)
      if (!instrument || deskIsGreen(first.reviews) || reviewSummary(first.reviews).blocked) {
        recordAgentOpinion(first)
        return first
      }
      const levelDp = instrument.price < 1 ? Math.max(instrument.dp, 4) : instrument.dp
      const exact = make({
        stopLoss: Number(
          (
            intent.price *
            (intent.side === 'buy' ? 1 - risk.stopLossPct / 100 : 1 + risk.stopLossPct / 100)
          ).toFixed(levelDp),
        ),
        takeProfit: Number(
          (
            intent.price *
            (intent.side === 'buy' ? 1 + risk.takeProfitPct / 100 : 1 - risk.takeProfitPct / 100)
          ).toFixed(levelDp),
        ),
        rr: risk.stopLossPct > 0 ? risk.takeProfitPct / risk.stopLossPct : 0,
      })
      const chosen =
        reviewSummary(exact.reviews).approve > reviewSummary(first.reviews).approve ? exact : first
      recordAgentOpinion(chosen)
      return chosen
    },
    [engine],
  )

  /**
   * Parks the bot's signals in the approvals inbox. One pending proposal per
   * market and direction at a time, so a repeated scan cannot stack duplicates.
   */
  const enqueueProposals = useCallback(
    (intents: BotIntent[]) => {
      if (intents.length > 0) {
        pushBotActivity({
          phase: 'scan',
          message: `Bot scan found ${intents.length} signal${intents.length === 1 ? '' : 's'}; parking them for approval.`,
        })
      }
      setProposals((prev) => {
        const fresh = intents
          .filter(
            (intent) =>
              !prev.some(
                (p) =>
                  p.status === 'pending' && p.symbol === intent.symbol && p.side === intent.side,
              ),
          )
          .map((intent, i) => proposalForIntent(intent, i))
        for (const proposal of fresh) {
          const summary = reviewSummary(proposal.reviews)
          pushBotActivity({
            phase: 'reviewed',
            symbol: proposal.symbol,
            message: `${proposal.symbol}: ${summary.approve}/5 approve, ${summary.revise} revise, ${summary.reject} reject — queued for approval.`,
            reviews: proposal.reviews,
          })
        }
        return [...fresh, ...prev].slice(0, 20)
      })
    },
    [proposalForIntent, pushBotActivity],
  )

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
    setNavMoreOpen(false)
  }, [view])

  const equityOf = useCallback(
    (pf: Portfolio) =>
      portfolioEquity(
        pf,
        (symbol) => engine.get(symbol)?.price,
        (contract) => {
          const underlying = engine.get(contract.underlying)
          return underlying ? optionMarkWithProvider(contract, underlying.price, underlying.vol) : 0
        },
      ),
    [engine],
  )

  /** Gross exposure by asset class, including short liability and option value. */
  const exposureOf = useCallback(
    (pf: Portfolio) => {
      const byClass = new Map<string, number>()
      let gross = 0
      let positions = 0
      const add = (cls: string, value: number) => {
        gross += Math.abs(value)
        byClass.set(cls, (byClass.get(cls) ?? 0) + Math.abs(value))
      }
      for (const [symbol, holding] of Object.entries(pf.holdings)) {
        const ins = engine.get(symbol)
        add(ins?.cls ?? 'unknown', holding.qty * (ins?.price ?? holding.avgCost))
        positions += 1
      }
      for (const [symbol, short] of Object.entries(shortsOf(pf))) {
        const ins = engine.get(symbol)
        add(ins?.cls ?? 'unknown', short.qty * (ins?.price ?? short.avgPrice))
        positions += 1
      }
      for (const holding of Object.values(optionsOf(pf))) {
        const underlying = engine.get(holding.underlying)
        const mark = underlying
          ? optionMarkWithProvider(holding, underlying.price, underlying.vol)
          : holding.avgPremium
        add(underlying?.cls ?? 'unknown', holding.qty * Math.max(0, mark) * OPTION_MULTIPLIER)
        positions += 1
      }
      return { gross, positions, byClass }
    },
    [engine],
  )

  /**
   * Builds the same five-agent review for a manual entry. The desk proposes
   * the stop and target from the armed model's risk profile plus recent
   * structure; an explicit setup (a sweep row, for example) can pass its own
   * levels instead.
   */
  const reviewManualOrder = useCallback(
    (
      symbol: string,
      side: Side,
      qty: number,
      type: OrderType,
      limit: number,
      setup?: {
        strategy: StrategyId
        indicators?: IndicatorReading[]
        stopLoss?: number
        takeProfit?: number
      },
      intent?: OrderIntent,
    ): Proposal | null => {
      const ins = engine.get(symbol)
      if (!ins) return null
      const isOption = intent?.kind === 'option'
      const isShort = intent?.kind === 'spot' && intent.direction === 'short'
      const contract: OptionContract | undefined = isOption
        ? {
            underlying: symbol,
            type: intent.optionType,
            strike: intent.strike,
            expiry: intent.expiry,
          }
        : undefined
      if (contract) {
        const existing = optionsOf(portfolioRef.current)[optionKey(contract)]
        const closing = side === 'buy' ? existing?.side === 'short' : existing?.side === 'long'
        if (closing) return null
      } else if (isShort) {
        if (side === 'buy' && shortsOf(portfolioRef.current)[symbol]) return null
      } else if (side !== 'buy') {
        return null
      }
      const strategy = setup?.strategy ?? botRef.current.strategy
      const risk = riskFor(botRef.current, strategy)
      const entry = contract
        ? type === 'limit' && limit > 0
          ? limit
          : optionMarkWithProvider(contract, ins.price, ins.vol)
        : type === 'limit' && limit > 0
          ? limit
          : ins.price
      if (!(entry > 0)) return null
      const direction = isOption ? (side === 'buy' ? 'long' : 'short') : isShort ? 'short' : 'long'
      const proposed =
        setup?.stopLoss && setup.takeProfit
          ? {
              stopLoss: setup.stopLoss,
              takeProfit: setup.takeProfit,
              rr:
                Math.abs(entry - setup.stopLoss) > 0
                  ? Math.abs(setup.takeProfit - entry) / Math.abs(entry - setup.stopLoss)
                  : 0,
            }
          : isOption || isShort
            ? {
                stopLoss: Number(
                  (
                    entry *
                    (1 - (direction === 'long' ? 1 : -1) * (risk.stopLossPct / 100))
                  ).toFixed(contract ? 4 : ins.dp),
                ),
                takeProfit: Number(
                  (
                    entry *
                    (1 + (direction === 'long' ? 1 : -1) * (risk.takeProfitPct / 100))
                  ).toFixed(contract ? 4 : ins.dp),
                ),
                rr: risk.stopLossPct > 0 ? risk.takeProfitPct / risk.stopLossPct : 0,
              }
            : proposeExitLevels({
                side,
                entry,
                instrument: ins,
                risk,
                strategyName: STRATEGIES.find((item) => item.id === strategy)?.name,
              })
      const proposal: Proposal = {
        id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${symbol}`,
        ts: Date.now(),
        symbol,
        side,
        qty,
        price: entry,
        direction,
        multiplier: contract ? OPTION_MULTIPLIER : 1,
        option: contract,
        reason: `Manual ${contract ? optionContractLabel(contract) : type} ${
          direction === 'short' ? 'short' : 'long'
        } entry on ${strategy}`,
        status: 'pending',
        strategy,
        regime: marketCondition(ins.history).regime,
        indicators: setup?.indicators,
        stopLoss: proposed.stopLoss,
        takeProfit: proposed.takeProfit,
        rr: proposed.rr,
      }
      proposal.reviews = buildProposalReviews(proposal, {
        instruments: engine.instruments,
        portfolio: portfolioRef.current,
        equity: equityOf(portfolioRef.current),
        risk,
        mandates: settingsRef.current.mandates,
        sentiment: sentimentRef.current[symbol] ?? null,
      })
      recordAgentOpinion(proposal)
      return proposal
    },
    [engine, equityOf],
  )

  /**
   * Applies the same exposure, position, entry-count and daily-loss governor to
   * manual entries. Closing orders never reach this path because
   * `reviewManualOrder` returns null for them.
   */
  const manualEntryRisk = useCallback(
    (reviewed: Proposal, ins: Instrument): ReturnType<typeof checkBotEntry> => {
      const pf = portfolioRef.current
      const exposure = exposureOf(pf)
      const opensPosition = reviewed.option
        ? !optionsOf(pf)[optionKey(reviewed.option)]
        : reviewed.direction === 'short'
          ? !shortsOf(pf)[reviewed.symbol]
          : !pf.holdings[reviewed.symbol]
      const proposedNotional = reviewed.qty * reviewed.price * (reviewed.multiplier ?? 1)
      const venue = brokersRef.current.find((broker) => broker.id === activeBrokerRef.current)
      const routedToVenue = Boolean(venue && venue.kind !== 'paper')
      const requireReal = settingsRef.current.requireRealData
      return checkBotEntry({
        instrument: ins,
        proposedNotional,
        currentClassExposure: exposure.byClass.get(ins.cls) ?? 0,
        currentExposure: exposure.gross,
        currentPositions: exposure.positions,
        tradesToday: entriesToday(historyRef.current, Date.now(), 'all'),
        opensPosition,
        equity: equityOf(pf),
        limits: settingsRef.current.limits,
        riskBlocks: riskBlocksRef.current.filter((block) => block.code !== 'graduation'),
        now: Date.now(),
        requiresVerifiedHistory: routedToVenue || requireReal,
        requiresRealQuote: requireReal,
        requiresLiveQuote: routedToVenue,
        allowClosedSession: !routedToVenue,
        allowStaleQuote: !routedToVenue,
      })
    },
    [equityOf, exposureOf],
  )

  /** Preview of the desk's proposed exits for the order ticket. */
  const proposeTicketExits = useCallback(
    (symbol: string, side: Side, type: OrderType, limit: number, strategy?: StrategyId | null) => {
      if (side !== 'buy') return null
      const ins = engine.get(symbol)
      if (!ins) return null
      const armed = strategy ?? botRef.current.strategy
      const entry = type === 'limit' && limit > 0 ? limit : ins.price
      const exits = proposeExitLevels({
        side,
        entry,
        instrument: ins,
        risk: riskFor(botRef.current, armed),
        strategyName: STRATEGIES.find((item) => item.id === armed)?.name,
      })
      return { stopLoss: exits.stopLoss, takeProfit: exits.takeProfit, rr: exits.rr }
    },
    [engine],
  )

  /**
   * Builds a reviewed batch for the auto desk. An empty market scans the whole
   * enabled universe; otherwise the scan is limited to that symbol. The batch
   * stops at the risk governor's position, entry and cash limits.
   */
  const prepareAutoDesk = useCallback(
    async (rawSymbol: string, requested = 1, onProgress?: (progress: DeskProgress) => void) => {
      const venue = brokersRef.current.find((broker) => broker.id === activeBrokerRef.current)
      const routedToVenue = Boolean(venue && venue.kind !== 'paper')
      const instruments =
        routedToVenue && venue
          ? engine.instruments.filter((item) => Boolean(venueSymbol(venue.kind, item.symbol)))
          : engine.instruments
      const now = Date.now()
      const activeReservations = [...approvalReservationsRef.current.values()].filter(
        (entry) => entry.expiresAt > now,
      )
      const reservedClassExposure: Partial<Record<AssetClass, number>> = {}
      for (const entry of activeReservations) {
        reservedClassExposure[entry.assetClass] =
          (reservedClassExposure[entry.assetClass] ?? 0) + entry.notional
      }
      return prepareDeskBatch(
        {
          instruments,
          valuationInstruments: engine.instruments,
          cfg: botRef.current,
          portfolio: portfolioRef.current,
          limits: settingsRef.current.limits,
          riskBlocks: riskBlocksRef.current,
          tradeHistory,
          requested,
          symbol: rawSymbol,
          now,
          requiresVerifiedHistory: routedToVenue || settingsRef.current.requireRealData,
          requiresRealQuote: settingsRef.current.requireRealData,
          requiresLiveQuote: routedToVenue,
          paperExecution: !routedToVenue,
          mandates: settingsRef.current.mandates,
          sentimentLoader: (symbol) => fetchSentiment(symbol),
          reservedPositions: activeReservations.filter((entry) => entry.opensPosition).length,
          reservedTradesToday: activeReservations.length,
          reservedExposure: activeReservations.reduce((sum, entry) => sum + entry.notional, 0),
          reservedClassExposure,
        },
        onProgress,
      )
    },
    [engine, tradeHistory],
  )

  /**
   * Stamps the stop and target on a position when its opening fill is booked,
   * using the settings of the strategy that opened it — the armed model for a
   * manual trade, the proposal's model for an approved one. A target is set
   * once per trade: adding to the position or arming another strategy never
   * moves it, and a closed position forgets its levels.
   */
  const syncExits = useCallback(
    (pf: Portfolio, booked: Fill[]) => {
      const next: ExitBook = { ...exitsRef.current }
      let changed = false
      for (const fill of booked) {
        const isOption = Boolean(fill.option)
        const isShort = fill.direction === 'short'
        const key = isOption
          ? `option:${optionKey(fill.option!)}`
          : isShort
            ? `short:${fill.symbol}`
            : fill.symbol
        const optionHolding = fill.option ? optionsOf(pf)[optionKey(fill.option)] : undefined
        const shortHolding = isShort ? shortsOf(pf)[fill.symbol] : undefined
        const longHolding = pf.holdings[fill.symbol]
        const sideCloses = isOption
          ? fill.side === 'buy'
            ? Boolean(optionHolding && optionHolding.side === 'short')
            : Boolean(optionHolding && optionHolding.side === 'long')
          : isShort
            ? fill.side === 'buy'
            : fill.side === 'sell'
        const fullyClosed = isOption ? !optionHolding : isShort ? !shortHolding : !longHolding
        const closing = fullyClosed && (fill.action === 'close' || (!fill.action && sideCloses))
        if (closing) {
          noVenueExitWarningRef.current.delete(key)
          brokerExitRetryAtRef.current.delete(key)
          if (next[key]) {
            delete next[key]
            changed = true
          }
          continue
        }
        const ins = engine.get(fill.symbol)
        if (!ins) continue
        if (isOption ? !optionHolding : isShort ? !shortHolding : !longHolding) continue
        if (next[key]) continue
        const risk = riskFor(botRef.current, fill.strategy ?? botRef.current.strategy)
        const entry = isOption || isShort ? fill.price : longHolding!.avgCost
        next[key] = exitForFill(fill, entry, risk, isOption ? 4 : ins.dp)
        changed = true
      }
      if (!changed) return
      exitsRef.current = next
      setExits(next)
    },
    [engine],
  )

  const historyRef = useRef<Fill[]>(tradeHistory)
  useEffect(() => {
    historyRef.current = tradeHistory
  }, [tradeHistory])

  useEffect(() => {
    auditRef.current = auditLog
  }, [auditLog])

  /** Appends to the desk log, collapsing a condition that merely persists. */
  const logEvent = useCallback((event: { kind: AuditKind; subject?: string; detail: string }) => {
    const next = noteOnce(auditRef.current, event)
    if (next === auditRef.current) return
    auditRef.current = next
    setAuditLog(next)
  }, [])

  const stopAutoForReconciliation = useCallback(
    (detail: string) => {
      const stopped = { ...botRef.current, running: false }
      botRef.current = stopped
      setBot(stopped)
      setSettings((prev) => {
        const withApproval = { ...prev, requireApproval: true }
        saveSettings(withApproval)
        settingsRef.current = withApproval
        return withApproval
      })
      logEvent({ kind: 'trade', detail })
    },
    [logEvent],
  )

  const clearPendingBrokerExit = (symbol: string) => {
    pendingBrokerExitsRef.current.delete(symbol)
    brokerExitRetryAtRef.current.delete(symbol)
    persistPendingBroker()
    logEvent({
      kind: 'order',
      subject: symbol,
      detail: 'Operator cleared the pending venue exit after checking the venue.',
    })
  }

  const clearPendingBrokerReservation = (id: string) => {
    const entry = approvalReservationsRef.current.get(id)
    approvalReservationsRef.current.delete(id)
    persistPendingBroker()
    if (entry) {
      logEvent({
        kind: 'order',
        subject: entry.symbol,
        detail: 'Operator cleared the pending venue buy reservation after checking the venue.',
      })
    }
  }

  const clearAllPendingBroker = () => {
    approvalReservationsRef.current.clear()
    pendingBrokerExitsRef.current.clear()
    brokerExitRetryAtRef.current.clear()
    persistPendingBroker()
    logEvent({ kind: 'order', detail: 'Operator cleared all pending venue checks.' })
  }

  /** Drops any auto-execution intent that the five-agent desk rejects. */
  const reviewedIntents = useCallback(
    (intents: BotIntent[]): BotIntent[] => {
      if (intents.length > 0) {
        pushBotActivity({
          phase: 'scan',
          message: `Bot scan found ${intents.length} signal${intents.length === 1 ? '' : 's'} in the verified universe.`,
        })
      }
      return intents.flatMap((intent) => {
        // Exits are risk-reducing and never wait on the entry desk review.
        if (intent.side === 'sell') return [intent]
        const proposal = proposalForIntent(intent, 0)
        const summary = reviewSummary(proposal.reviews)
        const green = deskIsGreen(proposal.reviews)
        pushBotActivity({
          phase: green ? 'reviewed' : 'review',
          symbol: proposal.symbol,
          message: green
            ? `${proposal.symbol}: 5/5 approve — released to auto execution.`
            : `${proposal.symbol}: ${summary.approve}/5 approve, ${summary.revise} revise, ${summary.reject} reject.`,
          reviews: proposal.reviews,
        })
        if (green) {
          return [
            {
              ...intent,
              qty: proposal.qty,
              stopLoss: proposal.stopLoss,
              takeProfit: proposal.takeProfit,
              proposalId: proposal.id,
            },
          ]
        }
        if (summary.blocked) settleAgentOpinion(proposal.id, 'blocked')
        logEvent({
          kind: 'block',
          subject: intent.symbol,
          detail: summary.blocked
            ? 'Desk review rejected this order; auto execution skipped it.'
            : summary.complete
              ? `Auto execution needs a unanimous desk: ${summary.approve} approve, ${summary.revise} revise, ${summary.reject} reject.`
              : 'Desk review was incomplete; auto execution skipped it.',
        })
        return []
      })
    },
    [proposalForIntent, logEvent, pushBotActivity],
  )

  /**
   * Stamps each fresh fill with the model that best explains it — the read on
   * the tape at that moment plus that model's record on this account — so the
   * log can mark it profitable, a minor loss or risky.
   */
  const withMatches = useCallback(
    (booked: Fill[]) => {
      if (booked.length === 0) return booked
      const records = strategyRecords(historyRef.current)
      return booked.map((fill) => {
        if (fill.match) return fill
        const ins = engine.get(fill.symbol)
        if (!ins) return fill
        return { ...fill, match: matchFill(ins, fill.side, botRef.current, records) }
      })
    },
    [engine],
  )

  /** Books fills into the visible feed and the synchronous archive in one step. */
  const recordFills = useCallback(
    (booked: Fill[], annotate = true) => {
      if (booked.length === 0) return
      const seen = new Set(historyRef.current.map((fill) => fill.id))
      const fresh = (annotate ? withMatches(booked) : booked).filter((fill) => !seen.has(fill.id))
      if (fresh.length === 0) return
      for (const fill of fresh) {
        const remaining = fill.option
          ? (optionsOf(portfolioRef.current)[optionKey(fill.option)]?.qty ?? 0)
          : fill.direction === 'short'
            ? (shortsOf(portfolioRef.current)[fill.symbol]?.qty ?? 0)
            : (portfolioRef.current.holdings[fill.symbol]?.qty ?? 0)
        const closingAttempt = fill.action === 'close' || (!fill.action && fill.side === 'sell')
        if (closingAttempt) {
          if (remaining <= 1e-8) {
            const reviewed = fill.proposalId ?? openReviewForSymbol(fill.symbol)?.id
            if (reviewed) {
              settleAgentExit(reviewed, {
                exitPrice: fill.price,
                realizedPnl: fill.pnl,
                reason: fill.reason,
                now: fill.ts,
              })
            }
          }
        } else if (fill.proposalId) {
          settleAgentOpinion(fill.proposalId, 'filled', { fillPrice: fill.price, now: fill.ts })
        }
      }
      historyRef.current = [...fresh, ...historyRef.current].slice(0, 1200)
      setTradeHistory((prev) => {
        const known = new Set(prev.map((fill) => fill.id))
        const added = fresh.filter((fill) => !known.has(fill.id))
        return added.length === 0 ? prev : [...added, ...prev].slice(0, 1200)
      })
      setFills((prev) => {
        const known = new Set(prev.map((fill) => fill.id))
        const added = fresh.filter((fill) => !known.has(fill.id))
        return added.length === 0 ? prev : [...added, ...prev].slice(0, 160)
      })
    },
    [withMatches],
  )

  /**
   * Sends the bot's proposed orders to the routed venue one by one and books
   * only fills the venue confirms. One batch is in flight at a time so a slow
   * venue cannot pile up duplicate orders.
   */
  const dispatchBotIntents = useCallback(
    async (intents: BotIntent[], conn: BrokerConnection) => {
      routingRef.current = true
      let pf = portfolioRef.current
      const booked: Fill[] = []
      let lastMessage: string | null = null
      let failed = false
      let acceptedWithoutFill = false
      const markUncertain = (intent: BotIntent) => {
        if (intent.side === 'sell') {
          pendingBrokerExitsRef.current.add(intent.symbol)
          return
        }
        const instrument = engine.get(intent.symbol)
        if (!instrument) return
        approvalReservationsRef.current.set(
          `uncertain-${Date.now()}-${intent.symbol}-${Math.random().toString(36).slice(2, 6)}`,
          {
            assetClass: instrument.cls,
            symbol: intent.symbol,
            notional: intent.qty * intent.price,
            opensPosition: !(portfolioRef.current.holdings[intent.symbol]?.qty > 0),
            expiresAt: Date.now() + BROKER_RESERVATION_TTL_MS,
          },
        )
      }
      try {
        for (const intent of intents) {
          if (!venueSymbol(conn.kind, intent.symbol)) continue
          if (intent.side === 'sell' && pendingBrokerExitsRef.current.has(intent.symbol)) continue
          if (
            intent.side === 'buy' &&
            [...approvalReservationsRef.current.values()].some(
              (entry) => entry.expiresAt > Date.now() && entry.symbol === intent.symbol,
            )
          )
            continue
          const routed = await submitBrokerOrder(conn, {
            symbol: intent.symbol,
            side: intent.side,
            qty: intent.qty,
            price: intent.price,
          })
          lastMessage = routed.message
          if (!routed.ok) {
            failed = true
            if (routed.status === 'unknown') {
              markUncertain(intent)
              acceptedWithoutFill = true
              logEvent({ kind: 'order', subject: intent.symbol, detail: routed.message })
              break
            }
            logEvent({ kind: 'order', subject: intent.symbol, detail: routed.message })
            continue
          }
          if (routed.status === 'accepted') {
            const acceptedInstrument = engine.get(intent.symbol)
            if (intent.side === 'sell') pendingBrokerExitsRef.current.add(intent.symbol)
            if (intent.side === 'buy' && acceptedInstrument) {
              approvalReservationsRef.current.set(
                `bot-${Date.now()}-${intent.symbol}-${Math.random().toString(36).slice(2, 6)}`,
                {
                  assetClass: acceptedInstrument.cls,
                  symbol: intent.symbol,
                  notional: intent.qty * acceptedInstrument.price,
                  opensPosition: !(portfolioRef.current.holdings[intent.symbol]?.qty > 0),
                  expiresAt: Date.now() + BROKER_RESERVATION_TTL_MS,
                },
              )
            }
            acceptedWithoutFill = true
            logEvent({ kind: 'order', subject: intent.symbol, detail: routed.message })
            break
          }
          if (!routed.filledQty || !routed.averagePrice) {
            failed = true
            markUncertain(intent)
            acceptedWithoutFill = true
            logEvent({
              kind: 'order',
              subject: intent.symbol,
              detail:
                'The venue response lacked confirmed fill details; check the venue before retrying.',
            })
            break
          }
          if (routed.status === 'partial') {
            logEvent({
              kind: 'order',
              subject: intent.symbol,
              detail: `${routed.message} The remaining quantity is not tracked here; reconcile it at the venue.`,
            })
          }
          const result = applyOrder(
            pf,
            intent.symbol,
            routed.averagePrice,
            intent.side,
            routed.filledQty,
          )
          if (!result.ok) {
            failed = true
            logEvent({
              kind: 'order',
              subject: intent.symbol,
              detail: `The venue confirmed a fill, but it could not be booked locally: ${result.error}`,
            })
            const intentInstrument = engine.get(intent.symbol)
            if (intent.side === 'sell') {
              pendingBrokerExitsRef.current.add(intent.symbol)
            } else if (intentInstrument) {
              approvalReservationsRef.current.set(
                `unbooked-${Date.now()}-${intent.symbol}-${Math.random().toString(36).slice(2, 6)}`,
                {
                  assetClass: intentInstrument.cls,
                  symbol: intent.symbol,
                  notional: routed.filledQty * routed.averagePrice,
                  opensPosition: !(portfolioRef.current.holdings[intent.symbol]?.qty > 0),
                  expiresAt: Date.now() + BROKER_RESERVATION_TTL_MS,
                },
              )
            }
            continue
          }
          if (intent.side === 'sell') pendingBrokerExitsRef.current.delete(intent.symbol)
          pf = result.portfolio
          booked.push({
            id: routed.orderId
              ? `broker-${routed.orderId}`
              : `bot-${Date.now()}-${intent.symbol}-${intent.side}`,
            ts: Date.now(),
            symbol: intent.symbol,
            side: intent.side,
            qty: routed.filledQty,
            price: routed.averagePrice,
            source: 'bot',
            reason: `${intent.reason} · confirmed fill by ${conn.label}`,
            pnl: result.pnl,
            strategy: intent.strategy,
            indicators: intent.indicators,
            stopLoss: intent.stopLoss,
            takeProfit: intent.takeProfit,
            proposalId: intent.proposalId,
            action: intent.side === 'buy' ? 'open' : 'close',
          })
        }
        if (booked.length > 0) {
          portfolioRef.current = pf
          setPortfolio(pf)
          recordFills(booked)
          syncExits(pf, booked)
        }
        if (acceptedWithoutFill) {
          const stopped = { ...botRef.current, running: false }
          botRef.current = stopped
          setBot(stopped)
          setSettings((prev) => {
            const withApproval = { ...prev, requireApproval: true }
            saveSettings(withApproval)
            settingsRef.current = withApproval
            return withApproval
          })
          logEvent({
            kind: 'trade',
            detail:
              'A routed venue order could not be confirmed as filled. Auto scanning was stopped until reconciliation.',
          })
        }
        if (lastMessage) {
          const message = lastMessage
          const next = brokersRef.current.map((b) =>
            b.id === conn.id
              ? {
                  ...b,
                  message,
                  checkedAt: Date.now(),
                  status: failed ? ('error' as const) : b.status,
                }
              : b,
          )
          brokersRef.current = next
          setBrokers(next)
        }
      } finally {
        persistPendingBroker()
        routingRef.current = false
      }
    },
    [engine, logEvent, persistPendingBroker, syncExits, recordFills],
  )

  const dispatchAttachedExit = useCallback(
    async (symbol: string, ins: Instrument, qty: number, reason: string, proposalId?: string) => {
      const retryAt = brokerExitRetryAtRef.current.get(symbol) ?? 0
      if (routingRef.current || pendingBrokerExitsRef.current.has(symbol) || retryAt > Date.now())
        return
      const brokerId = routesRef.current[ins.cls] ?? activeBrokerRef.current
      const conn = brokersRef.current.find((broker) => broker.id === brokerId)
      if (!conn || conn.kind === 'paper' || !venueSymbol(conn.kind, symbol)) {
        if (!noVenueExitWarningRef.current.has(symbol)) {
          noVenueExitWarningRef.current.add(symbol)
          logEvent({
            kind: 'order',
            subject: symbol,
            detail: 'Stop/target was hit, but no linked venue supports closing this instrument.',
          })
        }
        return
      }
      noVenueExitWarningRef.current.delete(symbol)

      pendingBrokerExitsRef.current.add(symbol)
      routingRef.current = true
      let keepPending = false
      try {
        const routed = await submitBrokerOrder(conn, {
          symbol,
          side: 'sell',
          qty,
          price: ins.price,
        })
        if (!routed.ok) {
          brokerExitRetryAtRef.current.delete(symbol)
          keepPending = routed.status !== 'rejected'
          if (routed.status === 'rejected') {
            brokerExitRetryAtRef.current.set(symbol, Date.now() + BROKER_EXIT_RETRY_MS)
          }
          logEvent({
            kind: 'order',
            subject: symbol,
            detail:
              routed.status === 'rejected'
                ? `${routed.message} Retrying in 60 seconds.`
                : routed.message,
          })
          return
        }
        brokerExitRetryAtRef.current.delete(symbol)
        if (routed.status === 'accepted' || !routed.filledQty || !routed.averagePrice) {
          keepPending = true
          logEvent({
            kind: 'order',
            subject: symbol,
            detail: `${routed.message} The local position remains open until the venue fill is confirmed; reconcile before retrying.`,
          })
          return
        }

        const result = applyOrder(
          portfolioRef.current,
          symbol,
          routed.averagePrice,
          'sell',
          routed.filledQty,
        )
        if (!result.ok) {
          keepPending = true
          logEvent({
            kind: 'order',
            subject: symbol,
            detail: `The venue confirmed an exit fill, but it could not be booked locally: ${result.error}. Reconcile before retrying.`,
          })
          return
        }
        const fill: Fill = {
          id: routed.orderId ? `broker-${routed.orderId}` : `exit-${Date.now()}-${symbol}`,
          ts: Date.now(),
          symbol,
          side: 'sell',
          qty: routed.filledQty,
          price: routed.averagePrice,
          source: 'manual',
          reason: `${reason} · confirmed fill by ${conn.label}`,
          pnl: result.pnl,
          action: 'close',
          ...(proposalId ? { proposalId } : {}),
        }
        portfolioRef.current = result.portfolio
        setPortfolio(result.portfolio)
        recordFills([fill])
        syncExits(result.portfolio, [fill])
        logEvent({
          kind: 'trade',
          subject: symbol,
          detail: `${reason} · ${conn.label} confirmed the exit at ${fmtPrice(routed.averagePrice, ins.dp)}.`,
        })
        if (routed.status === 'partial') {
          logEvent({
            kind: 'order',
            subject: symbol,
            detail: `${routed.message} The remaining position stays open with its exit attached.`,
          })
        }
      } catch (error) {
        keepPending = true
        brokerExitRetryAtRef.current.delete(symbol)
        logEvent({
          kind: 'order',
          subject: symbol,
          detail: `Could not confirm the broker exit: ${error instanceof Error ? error.message : String(error)}. Check the venue before retrying.`,
        })
      } finally {
        if (!keepPending) pendingBrokerExitsRef.current.delete(symbol)
        persistPendingBroker()
        routingRef.current = false
      }
    },
    [logEvent, persistPendingBroker, syncExits, recordFills],
  )

  /** Cash-settles paper options at intrinsic value once their expiry passes. */
  const settleExpiredOptions = useCallback(() => {
    const expired = expiredOptions(portfolioRef.current)
    if (expired.length === 0) return
    let pf = portfolioRef.current
    let nextBook: ExitBook | null = null
    const fills: Fill[] = []
    for (const option of expired) {
      const ins = engine.get(option.underlying)
      if (!ins || !(ins.price > 0)) continue
      const intrinsic = optionIntrinsic(ins.price, option.strike, option.type)
      const side = option.side === 'long' ? 'sell' : 'buy'
      const result = applyOptionOrder(pf, option, side, option.qty, intrinsic, {
        allowExpired: true,
        force: true,
        underlyingPrice: ins.price,
      })
      if (!result.ok) {
        logEvent({
          kind: 'block',
          subject: option.underlying,
          detail: `Expired option could not be settled: ${result.error}`,
        })
        continue
      }
      pf = result.portfolio
      fills.push({
        id: `expiry-${Date.now()}-${optionKey(option)}`,
        ts: Date.now(),
        symbol: option.underlying,
        side,
        qty: option.qty,
        price: intrinsic,
        source: 'manual',
        reason: `Expired ${optionContractLabel(option)} settled at intrinsic ${fmtPrice(intrinsic, 4)}`,
        pnl: result.pnl,
        action: 'close',
        option: {
          underlying: option.underlying,
          type: option.type,
          strike: option.strike,
          expiry: option.expiry,
        },
      })
      const key = `option:${optionKey(option)}`
      if (exitsRef.current[key]) {
        nextBook = { ...(nextBook ?? exitsRef.current) }
        delete nextBook[key]
      }
    }
    if (nextBook) {
      exitsRef.current = nextBook
      setExits(nextBook)
    }
    if (fills.length > 0) {
      portfolioRef.current = pf
      setPortfolio(pf)
      recordFills(fills, false)
      for (const fill of fills) {
        logEvent({ kind: 'trade', subject: fill.symbol, detail: fill.reason })
      }
    }
  }, [engine, logEvent, recordFills])

  /**
   * Evaluates attached stops and targets against the latest quote. It is
   * intentionally separate from the scan loop so a streaming quote can close a
   * position at the moment it crosses a level instead of waiting for the next
   * 900 ms scan.
   */
  const checkExits = useCallback(() => {
    const book = exitsRef.current
    if (routingRef.current || Object.keys(book).length === 0) return
    let pf = portfolioRef.current
    const exitFills: Fill[] = []
    let nextBook: ExitBook | null = null
    for (const [key, armed] of Object.entries(book)) {
      const isShortKey = key.startsWith('short:')
      const isOptionKey = key.startsWith('option:')
      const option = isOptionKey ? optionsOf(pf)[key.slice('option:'.length)] : undefined
      const shortHolding = isShortKey ? shortsOf(pf)[key.slice('short:'.length)] : undefined
      const symbol = option?.underlying ?? (isShortKey ? key.slice('short:'.length) : key)
      const held = pf.holdings[symbol]
      const ins = engine.get(symbol)
      const live = isOptionKey
        ? Boolean(option)
        : isShortKey
          ? Boolean(shortHolding)
          : Boolean(held)
      if (!live || !ins) {
        noVenueExitWarningRef.current.delete(key)
        brokerExitRetryAtRef.current.delete(key)
        nextBook = { ...(nextBook ?? book) }
        delete nextBook[key]
        continue
      }
      if (marketState(ins.cls) !== 'open') continue
      if (quoteStale(ins, Date.now(), settingsRef.current.limits.maxQuoteAgeSec * 1000)) continue
      const market = option ? optionMarkWithProvider(option, ins.price, ins.vol) : ins.price
      if (!(market > 0)) continue
      const dp = option ? 4 : ins.dp
      let exit = armed
      const trailed = trailExit(exit, market, dp)
      if (trailed) {
        exit = trailed
        nextBook = { ...(nextBook ?? book) }
        nextBook[key] = trailed
      }
      const hit = exitHit(exit, market)
      if (!hit) continue
      if (!isOptionKey && !isShortKey && pendingBrokerExitsRef.current.has(symbol)) continue
      const brokerId = routesRef.current[ins.cls] ?? activeBrokerRef.current
      const exitVenue = brokersRef.current.find((broker) => broker.id === brokerId)
      if (
        !isOptionKey &&
        !isShortKey &&
        ((exitVenue && exitVenue.kind !== 'paper') || (!exitVenue && brokerId !== PAPER_BROKER_ID))
      ) {
        void dispatchAttachedExit(
          symbol,
          ins,
          held!.qty,
          hit === 'stop' ? 'Stop loss hit' : 'Take profit hit',
          armed.proposalId,
        )
        continue
      }
      const reason =
        hit === 'stop'
          ? `Stop loss hit at ${fmtPrice(market, dp)}`
          : `Take profit hit at ${fmtPrice(market, dp)}`
      if (isOptionKey && option) {
        const result = applyOptionOrder(
          pf,
          option,
          option.side === 'long' ? 'sell' : 'buy',
          option.qty,
          market,
          { force: true, underlyingPrice: ins.price },
        )
        if (!result.ok) {
          logEvent({
            kind: 'block',
            subject: symbol,
            detail: `Attached option exit could not be booked: ${result.error}`,
          })
          continue
        }
        pf = result.portfolio
        nextBook = { ...(nextBook ?? book) }
        delete nextBook[key]
        exitFills.push({
          id: `exit-${Date.now()}-${key}`,
          ts: Date.now(),
          symbol,
          side: option.side === 'long' ? 'sell' : 'buy',
          qty: option.qty,
          price: market,
          source: 'manual',
          reason: `${reason} · ${optionContractLabel(option)}`,
          pnl: result.pnl,
          action: 'close',
          option: {
            underlying: option.underlying,
            type: option.type,
            strike: option.strike,
            expiry: option.expiry,
          },
          ...(armed.proposalId ? { proposalId: armed.proposalId } : {}),
        })
      } else if (isShortKey && shortHolding) {
        const result = applyShortOrder(pf, symbol, market, 'buy', shortHolding.qty, { force: true })
        if (!result.ok) {
          logEvent({
            kind: 'block',
            subject: symbol,
            detail: `Attached short exit could not be booked: ${result.error}`,
          })
          continue
        }
        pf = result.portfolio
        nextBook = { ...(nextBook ?? book) }
        delete nextBook[key]
        exitFills.push({
          id: `exit-${Date.now()}-${key}`,
          ts: Date.now(),
          symbol,
          side: 'buy',
          qty: shortHolding.qty,
          price: market,
          source: 'manual',
          reason,
          pnl: result.pnl,
          direction: 'short',
          action: 'close',
          ...(armed.proposalId ? { proposalId: armed.proposalId } : {}),
        })
      } else if (held) {
        const result = applyOrder(pf, symbol, market, 'sell', held.qty)
        if (!result.ok) {
          logEvent({
            kind: 'block',
            subject: symbol,
            detail: `Attached exit could not be booked: ${result.error}`,
          })
          continue
        }
        pf = result.portfolio
        nextBook = { ...(nextBook ?? book) }
        delete nextBook[key]
        exitFills.push({
          id: `exit-${Date.now()}-${key}`,
          ts: Date.now(),
          symbol,
          side: 'sell',
          qty: held.qty,
          price: market,
          source: 'manual',
          reason,
          pnl: result.pnl,
          action: 'close',
          ...(armed.proposalId ? { proposalId: armed.proposalId } : {}),
        })
      }
    }
    if (nextBook) {
      exitsRef.current = nextBook
      setExits(nextBook)
    }
    if (exitFills.length > 0) {
      portfolioRef.current = pf
      setPortfolio(pf)
      recordFills(exitFills, false)
      for (const fill of exitFills) {
        logEvent({
          kind: 'trade',
          subject: fill.symbol,
          detail: `${fill.reason ?? 'Attached exit filled'} · ${units(fill.qty)} ${fill.symbol}.`,
        })
      }
    }
  }, [engine, dispatchAttachedExit, logEvent, recordFills])

  // Every applied quote can move the tape through a stop or target. `now` is
  // bumped by the quote pump, so this effect runs between scans as well.
  useEffect(() => {
    settleExpiredOptions()
    checkExits()
  }, [now, settleExpiredOptions, checkExits])

  /**
   * One scan of the desk: advance the tape, roll the day, run the bot, fill
   * resting limits and evaluate stops and targets. It used to live inside the
   * interval; lifting it out is what lets a wake-up after a background pause
   * replay the scans it missed.
   */
  const step = useCallback(() => {
    engine.tick()
    settleExpiredOptions()
    // Risk-reducing exits are checked before the bot can add risk or a limit
    // can fill on the same tick.
    checkExits()

    const pricesNow: Record<string, number> = {}
    for (const ins of engine.instruments) pricesNow[ins.symbol] = ins.price
    const alertPass = evaluateAlerts(alertsRef.current, pricesNow, Date.now())
    if (alertPass.triggered.length > 0) {
      alertsRef.current = alertPass.alerts
      setAlerts(alertPass.alerts)
      for (const alert of alertPass.triggered) {
        const dp = engine.get(alert.symbol)?.dp ?? 2
        logEvent({
          kind: 'alert',
          subject: alert.symbol,
          detail: `${alert.direction === 'above' ? 'Crossed above' : 'Crossed below'} ${fmtPrice(alert.price, dp)}.`,
        })
        notifyPriceAlert(alert)
      }
    }

    tickRef.current += 1
    setNow(Date.now())

    // Roll the day's equity anchor at local midnight, so the daily loss
    // limit resets without a reload.
    if (dayAnchorRef.current.day !== governorRef.current.day) {
      governorRef.current = dayAnchorRef.current
      setGovernor(dayAnchorRef.current)
    }

    const blocks = riskBlocksRef.current
    const scannedAt = Date.now()
    const reservedClassExposure = new Map<AssetClass, number>()
    let reservedExposure = 0
    let reservedPositions = 0
    let reservedTradesToday = 0
    /** Asked before every entry; exits are never blocked. */
    const entryBlock = (ins: Instrument, proposedNotional: number): string | null => {
      const holdings = Object.entries(portfolioRef.current.holdings).filter(
        ([, holding]) => holding.qty > 0,
      )
      const currentClassExposure = holdings.reduce((sum, [symbol, holding]) => {
        const heldInstrument = engine.get(symbol)
        return heldInstrument?.cls === ins.cls ? sum + holding.qty * heldInstrument.price : sum
      }, 0)
      const currentExposure = holdings.reduce((sum, [symbol, holding]) => {
        const heldInstrument = engine.get(symbol)
        return heldInstrument ? sum + holding.qty * heldInstrument.price : sum
      }, 0)
      const reserved = reservedClassExposure.get(ins.cls) ?? 0
      const approvalReservations = [...approvalReservationsRef.current.values()].filter(
        (entry) => entry.expiresAt > scannedAt,
      )
      const approvalReservedClass = approvalReservations
        .filter((entry) => entry.assetClass === ins.cls)
        .reduce((sum, entry) => sum + entry.notional, 0)
      const approvalReservedExposure = approvalReservations.reduce(
        (sum, entry) => sum + entry.notional,
        0,
      )
      if (approvalReservations.some((entry) => entry.symbol === ins.symbol)) {
        const reason = 'A venue buy for this symbol is still awaiting confirmation.'
        logEvent({ kind: 'block', subject: ins.symbol, detail: reason })
        return reason
      }
      const opensPosition = !portfolioRef.current.holdings[ins.symbol]
      const venue = botRef.current.routeToBroker
        ? brokersRef.current.find((b) => b.id === activeBrokerRef.current)
        : undefined
      const gate = checkBotEntry({
        instrument: ins,
        proposedNotional,
        currentClassExposure,
        reservedClassExposure: reserved + approvalReservedClass,
        currentExposure,
        reservedExposure: reservedExposure + approvalReservedExposure,
        currentPositions: holdings.length,
        reservedPositions:
          reservedPositions + approvalReservations.filter((entry) => entry.opensPosition).length,
        tradesToday: entriesToday(historyRef.current, scannedAt),
        reservedTradesToday: reservedTradesToday + approvalReservations.length,
        opensPosition,
        equity: equityOf(portfolioRef.current),
        limits: settingsRef.current.limits,
        riskBlocks: blocks,
        now: scannedAt,
        requiresVerifiedHistory:
          Boolean(venue && venue.kind !== 'paper') || settingsRef.current.requireRealData,
        requiresRealQuote: settingsRef.current.requireRealData,
        requiresLiveQuote: Boolean(venue && venue.kind !== 'paper'),
      })
      if (gate) {
        logEvent({ kind: gate.kind, subject: ins.symbol, detail: gate.reason })
        return gate.reason
      }
      reservedClassExposure.set(ins.cls, reserved + proposedNotional)
      reservedExposure += proposedNotional
      if (opensPosition) reservedPositions += 1
      reservedTradesToday += 1
      return null
    }

    // Only verified markets reach the bot. Hydration is progressive, so a scan
    // starts with the markets already verified while the rest load.
    const botInstruments = engine.instruments.filter((ins) => ins.historyVerified)
    if (botRef.current.running) {
      const venue = botRef.current.routeToBroker
        ? brokersRef.current.find((b) => b.id === activeBrokerRef.current)
        : undefined
      const maxPositionPct = Math.min(
        12,
        botRef.current.maxAllocPct / Math.max(1, settingsRef.current.limits.maxPositions),
      )
      if (settingsRef.current.requireApproval) {
        // Approval mode: the scan only proposes, the trader decides.
        const plan = runBotStep(
          botInstruments,
          portfolioRef.current,
          botRef.current,
          cooldownsRef.current,
          tickRef.current,
          true,
          exitsRef.current,
          entryBlock,
          maxPositionPct,
        )
        if (plan.intents.length > 0) enqueueProposals(plan.intents)
      } else if (!routingRef.current && venue && venue.kind !== 'paper') {
        const plan = runBotStep(
          botInstruments,
          portfolioRef.current,
          botRef.current,
          cooldownsRef.current,
          tickRef.current,
          true,
          exitsRef.current,
          entryBlock,
          maxPositionPct,
        )
        const intents = reviewedIntents(plan.intents)
        if (intents.length > 0) void dispatchBotIntents(intents, venue)
      } else if (!routingRef.current) {
        const plan = runBotStep(
          botInstruments,
          portfolioRef.current,
          botRef.current,
          cooldownsRef.current,
          tickRef.current,
          true,
          exitsRef.current,
          entryBlock,
          maxPositionPct,
        )
        const intents = reviewedIntents(plan.intents)
        if (intents.length > 0) {
          let pf = portfolioRef.current
          const booked: Fill[] = []
          for (const intent of intents) {
            const result = applyOrder(pf, intent.symbol, intent.price, intent.side, intent.qty)
            if (!result.ok) {
              logEvent({ kind: 'order', subject: intent.symbol, detail: result.error })
              continue
            }
            pf = result.portfolio
            booked.push({
              id: `bot-${Date.now()}-${intent.symbol}-${intent.side}`,
              ts: Date.now(),
              symbol: intent.symbol,
              side: intent.side,
              qty: intent.qty,
              price: intent.price,
              source: 'bot',
              reason: intent.reason,
              pnl: result.pnl,
              strategy: intent.strategy,
              indicators: intent.indicators,
              stopLoss: intent.stopLoss,
              takeProfit: intent.takeProfit,
              proposalId: intent.proposalId,
              action: intent.side === 'buy' ? 'open' : 'close',
            })
          }
          if (booked.length > 0) {
            portfolioRef.current = pf
            setPortfolio(pf)
            recordFills(booked)
            syncExits(pf, booked)
          }
        }
      }
    }

    // resting limit orders: fill when the market trades through the price
    if (!routingRef.current && ordersRef.current.some((order) => order.status === 'working')) {
      let pf = portfolioRef.current
      const fillsNow: Fill[] = []
      const next: WorkingOrder[] = ordersRef.current.map((order) => {
        if (order.status !== 'working') return order
        const ins = engine.get(order.symbol)
        if (!ins) {
          if (order.proposalId) settleAgentOpinion(order.proposalId, 'expired')
          return { ...order, status: 'cancelled', note: 'Instrument unavailable' }
        }
        if (marketState(ins.cls) !== 'open') return order
        if (quoteStale(ins, Date.now(), settingsRef.current.limits.maxQuoteAgeSec * 1000))
          return order
        if (order.option && !(order.option.expiry > Date.now())) {
          if (order.proposalId) settleAgentOpinion(order.proposalId, 'expired')
          return { ...order, status: 'cancelled', note: 'Contract expired before the limit filled' }
        }
        const market = order.option
          ? optionMarkWithProvider(order.option, ins.price, ins.vol)
          : ins.price
        const dp = order.option ? 4 : ins.dp
        if (!limitReached(order, market)) return order
        if (!validExitLevels(order.side, market, order.stopLoss, order.takeProfit)) {
          if (order.proposalId) settleAgentOpinion(order.proposalId, 'expired')
          return {
            ...order,
            status: 'cancelled',
            note: 'Stop and target are on the wrong side of the fill price',
          }
        }
        const optionHolding = order.option ? optionsOf(pf)[optionKey(order.option)] : undefined
        const closingOption = order.option
          ? order.side === 'buy'
            ? optionHolding?.side === 'short'
            : optionHolding?.side === 'long'
          : false
        const force = order.option
          ? order.side === 'buy' && closingOption
          : order.direction === 'short' && order.side === 'buy'
        const result = order.option
          ? applyOptionOrder(pf, order.option, order.side, order.qty, market, {
              force,
              underlyingPrice: ins.price,
            })
          : order.direction === 'short'
            ? applyShortOrder(pf, order.symbol, market, order.side, order.qty, { force })
            : applyOrder(pf, order.symbol, market, order.side, order.qty)
        if (!result.ok) {
          if (order.proposalId) settleAgentOpinion(order.proposalId, 'expired')
          return { ...order, status: 'cancelled', note: result.error }
        }
        pf = result.portfolio
        const optionLabelText = order.option ? optionContractLabel(order.option) : order.symbol
        fillsNow.push({
          id: `limit-${order.id}`,
          ts: Date.now(),
          symbol: order.symbol,
          side: order.side,
          qty: order.qty,
          price: market,
          source: 'manual',
          reason: `Limit order filled at ${fmtPrice(market, dp)} · ${optionLabelText}`,
          pnl: result.pnl,
          stopLoss: order.stopLoss,
          takeProfit: order.takeProfit,
          ...(order.option ? { option: order.option } : {}),
          ...(order.direction === 'short' ? { direction: 'short' as const } : {}),
          ...(order.strategy ? { strategy: order.strategy } : {}),
          ...(order.indicators ? { indicators: order.indicators } : {}),
          ...(order.proposalId ? { proposalId: order.proposalId } : {}),
          action: order.option
            ? closingOption
              ? 'close'
              : 'open'
            : order.direction === 'short'
              ? order.side === 'sell'
                ? 'open'
                : 'close'
              : order.side === 'buy'
                ? 'open'
                : 'close',
        })
        return { ...order, status: 'filled', note: `Filled at ${fmtPrice(market, dp)}` }
      })
      ordersRef.current = next
      setOrders(next)
      if (fillsNow.length > 0) {
        portfolioRef.current = pf
        setPortfolio(pf)
        recordFills(fillsNow)
        syncExits(pf, fillsNow)
      }
    }

    // Stops and targets also run on quote updates; this keeps the scan path
    // idempotent and ensures the levels are checked before new entries.
    checkExits()

    const equityNow = equityOf(portfolioRef.current)
    const sampledAt = Date.now()
    setEquitySeries((prev) => {
      const lastPoint = prev[prev.length - 1]
      if (lastPoint && Math.abs(lastPoint.v - equityNow) < 0.005) return prev
      return [...prev, { t: sampledAt, v: equityNow }].slice(-1200)
    })
  }, [
    engine,
    equityOf,
    dispatchBotIntents,
    enqueueProposals,
    reviewedIntents,
    syncExits,
    settleExpiredOptions,
    checkExits,
    logEvent,
    recordFills,
  ])

  const lastScanRef = useRef(Date.now())

  useEffect(() => {
    const id = window.setInterval(() => {
      lastScanRef.current = Date.now()
      step()
    }, TICK_MS)

    // Browsers throttle timers in a hidden tab and Android may pause the
    // WebView outright. On return, replay the scans that were missed so stops,
    // targets and limits are judged against the tape as it is now — and say so
    // in the desk log, because a silent gap is indistinguishable from a broken
    // bot.
    const onVisibility = () => {
      if (document.hidden) {
        if (botRef.current.running) {
          logEvent({
            kind: 'halt',
            detail: 'Desk went to the background — scans pause here and catch up on return',
          })
        }
        return
      }
      const plan = catchUp(lastScanRef.current, Date.now())
      for (let i = 0; i < plan.scans; i += 1) step()
      lastScanRef.current = Date.now()
      if (botRef.current.running) {
        logEvent({
          kind: 'resume',
          detail:
            plan.scans > 0
              ? `Caught up ${plan.scans} scan${plan.scans === 1 ? '' : 's'} after ${humanSpan(
                  plan.stalledMs,
                )} in the background`
              : `Back in the foreground after ${humanSpan(plan.stalledMs)}`,
        })
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [step, logEvent])

  // The whole desk, written to this browser. Equity samples arrive every tick,
  // so writes are coalesced; the latest snapshot is flushed when the tab hides
  // or unloads, because a background pause must not lose the last change.
  const deskSnapshot: StoredState = {
    portfolio,
    fills,
    history: tradeHistory,
    bot,
    orders,
    equity: equitySeries,
    brokers,
    activeBroker,
    routes,
    exits,
    audit: auditLog,
    governor,
    flows,
  }
  const deskSnapshotRef = useRef(deskSnapshot)
  const saveTimerRef = useRef<number | null>(null)
  useEffect(() => {
    deskSnapshotRef.current = deskSnapshot
  })
  useEffect(() => {
    // Throttle, not debounce: a running bot changes equity every tick, and a
    // trailing timer would keep resetting and never write.
    if (saveTimerRef.current !== null) return
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null
      setStorageWarning(!saveDesk(deskSnapshotRef.current))
    }, 800)
  }, [
    portfolio,
    fills,
    tradeHistory,
    bot,
    orders,
    equitySeries,
    brokers,
    activeBroker,
    routes,
    exits,
    auditLog,
    governor,
    flows,
  ])
  useEffect(() => {
    const flush = () => {
      saveDesk(deskSnapshotRef.current)
    }
    const onVisibility = () => {
      if (document.hidden) flush()
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // A new venue or route can make a previously unsupported exit routable.
  useEffect(() => {
    noVenueExitWarningRef.current.clear()
    brokerExitRetryAtRef.current.clear()
  }, [brokers, routes, activeBroker])

  // Opt-in server snapshots are pushed on a slow timer, never per render. The
  // local save remains the primary copy; a failed push only leaves a log note.
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden) return
      const sync = loadDeskSync()
      if (!sync.auto || !sync.key || !sync.url) return
      void pushDeskSync(sync, deskSnapshotRef.current).then((result) => {
        if (result.ok) {
          const latest = loadDeskSync()
          if (latest.url === sync.url && latest.key === sync.key) {
            saveDeskSync({ ...latest, lastPushedAt: Date.now() })
          }
          return
        }
        logEvent({ kind: 'feed', detail: `Server sync failed: ${result.error}` })
      })
    }, 30_000)
    return () => window.clearInterval(id)
  }, [logEvent])

  const selectedPending =
    !engine.get(selected) && (catalogStatus.at === 0 || Boolean(catalogStatus.loading))
  const instrument = engine.get(selected) ?? engine.instruments[0]

  const markOptionContract = (contract: OptionContract): number => {
    const underlying = engine.get(contract.underlying)
    return underlying ? optionMarkWithProvider(contract, underlying.price, underlying.vol) : 0
  }

  const holdingRows: { instrument: Instrument; holding: Holding; value: number }[] = []
  for (const [symbol, holding] of Object.entries(portfolio.holdings)) {
    const held = engine.get(symbol)
    if (held) holdingRows.push({ instrument: held, holding, value: holding.qty * held.price })
  }
  holdingRows.sort((a, b) => b.value - a.value)

  const shortRows: { instrument: Instrument; short: ShortHolding; value: number }[] = []
  for (const [symbol, short] of Object.entries(shortsOf(portfolio))) {
    const held = engine.get(symbol)
    if (held) shortRows.push({ instrument: held, short, value: short.qty * held.price })
  }
  shortRows.sort((a, b) => b.value - a.value)

  const optionRows: { key: string; holding: OptionHolding; mark: number; value: number }[] = []
  for (const [key, holding] of Object.entries(optionsOf(portfolio))) {
    const mark = markOptionContract(holding)
    const sign = holding.side === 'long' ? 1 : -1
    optionRows.push({
      key,
      holding,
      mark,
      value: sign * holding.qty * mark * OPTION_MULTIPLIER,
    })
  }
  optionRows.sort((a, b) => Math.abs(b.value) - Math.abs(a.value))

  const positionRows: PositionRow[] = [
    ...holdingRows.map((row) => ({
      key: `long-${row.instrument.symbol}`,
      label: row.instrument.symbol,
      detail: `${units(row.holding.qty)} units`,
      value: row.value,
      pnlPct: ((row.instrument.price - row.holding.avgCost) / row.holding.avgCost) * 100,
      tone: 'long' as const,
      symbol: row.instrument.symbol,
    })),
    ...shortRows.map((row) => ({
      key: `short-${row.instrument.symbol}`,
      label: row.instrument.symbol,
      detail: `${units(row.short.qty)} short`,
      value: row.value,
      pnlPct: ((row.short.avgPrice - row.instrument.price) / row.short.avgPrice) * 100,
      tone: 'short' as const,
      symbol: row.instrument.symbol,
    })),
    ...optionRows.map((row) => ({
      key: `option-${row.key}`,
      label: optionContractLabel(row.holding),
      detail: `${row.holding.side} ${units(row.holding.qty)} contract${row.holding.qty === 1 ? '' : 's'}`,
      value: row.value,
      pnlPct:
        row.holding.avgPremium > 0
          ? (row.holding.side === 'long' ? 1 : -1) *
            ((row.mark - row.holding.avgPremium) / row.holding.avgPremium) *
            100
          : 0,
      tone: 'option' as const,
      symbol: row.holding.underlying,
    })),
  ]

  const equity = portfolioEquity(
    portfolio,
    (symbol) => engine.get(symbol)?.price,
    markOptionContract,
  )
  const netRealized = useMemo(() => {
    const stats = tradeStats(roundTrips(tradeHistory))
    return stats.grossProfit - stats.grossLoss
  }, [tradeHistory])
  const maintenance = maintenanceMargin(portfolio, (symbol) => engine.get(symbol)?.price)
  const marginExcess = equity - maintenance
  const unrealized =
    holdingRows.reduce((sum, row) => sum + (row.value - row.holding.qty * row.holding.avgCost), 0) +
    shortRows.reduce(
      (sum, row) => sum + (row.short.avgPrice - row.instrument.price) * row.short.qty,
      0,
    ) +
    optionRows.reduce((sum, row) => {
      const sign = row.holding.side === 'long' ? 1 : -1
      return sum + sign * (row.mark - row.holding.avgPremium) * row.holding.qty * OPTION_MULTIPLIER
    }, 0)

  const activeBrokerConn =
    brokers.find((b) => b.id === activeBrokerRef.current) ?? paperConnection()

  const agentInstruments = engine.instruments
  const agentContext = useMemo<AgentQuestionContext>(
    () => ({
      instruments: agentInstruments,
      instrument,
      portfolio,
      equity,
      strategy: bot.strategy,
      risk: riskFor(bot, bot.strategy),
      maxQuoteAgeSec: settings.limits.maxQuoteAgeSec,
      brokerLabel: activeBrokerConn.kind === 'paper' ? 'Paper ledger' : activeBrokerConn.label,
      mandates: settings.mandates,
      sentiment: sentimentBySymbol[instrument.symbol] ?? null,
    }),
    [
      agentInstruments,
      instrument,
      portfolio,
      equity,
      bot,
      settings.limits.maxQuoteAgeSec,
      settings.mandates,
      sentimentBySymbol,
      activeBrokerConn,
    ],
  )

  const quotePrices: Record<string, number> = {}
  for (const ins of engine.instruments) quotePrices[ins.symbol] = ins.price
  const riskRows = [
    ...holdingRows.map((row) => ({
      symbol: row.instrument.symbol,
      cls: row.instrument.cls,
      value: row.value,
      qty: row.holding.qty,
      price: row.instrument.price,
    })),
    ...shortRows.map((row) => ({
      symbol: row.instrument.symbol,
      cls: row.instrument.cls,
      value: row.value,
      qty: row.short.qty,
      price: row.instrument.price,
    })),
    ...optionRows.flatMap((row) => {
      const underlying = engine.get(row.holding.underlying)
      return underlying
        ? [
            {
              symbol: optionContractLabel(row.holding),
              cls: underlying.cls,
              value: Math.abs(row.value),
              qty: row.holding.qty,
              price: underlying.price,
            },
          ]
        : []
    }),
  ]

  /** What the last quote pull reached and what it could not, for the feed badge. */
  const feedTitle = (() => {
    if (quoteFeed.at === 0) return 'Waiting for the first live quote pull'
    const lines = [`Pulled ${clockTime(quoteFeed.at)}`]
    if (quoteFeed.sources.length > 0) {
      lines.push(
        ...quoteFeed.sources.map(
          (s) => `${s.name} — ${s.detail}${s.at ? ` · ${clockTime(s.at)}` : ''}`,
        ),
      )
    }
    if (quoteFeed.failed.length > 0) {
      lines.push('Feed errors:', ...quoteFeed.failed.map((f) => `· ${f}`))
    }
    const quoted = engine.instruments.filter((instrument) => instrument.live)
    const streams = quoted.filter((instrument) => instrument.quoteKind === 'stream').length
    const snapshots = quoted.length - streams
    lines.push(
      `Coverage — ${streams} streaming, ${snapshots} snapshots, ${engine.instruments.length - quoted.length} simulated`,
    )
    lines.push(`Crypto stream — ${streamStatus.detail}`)
    lines.push(`Stocks & energy stream — ${equityStatus.detail}`)
    if (settings.streamUrl.trim()) lines.push(`Your bridge — ${bridgeStatus.detail}`)
    lines.push(
      'US stocks use the NYSE directory plus the Yahoo pricing stream; energy uses the Yahoo pricing stream. Metals and FX remain delayed provider fixes, not tick streams.',
    )
    return lines.join('\n')
  })()
  const feedFailed =
    quoteFeed.failed.length +
    (streamStatus.state === 'error' ? 1 : 0) +
    (equityStatus.state === 'error' ? 1 : 0)
  const feedLive =
    quoteFeed.live > 0 || streamStatus.state === 'live' || equityStatus.state === 'live'
  const feedIssueCount =
    feedFailed > 0 ? ` · ${feedFailed} issue${feedFailed === 1 ? '' : 's'}` : ''
  const feedBadge =
    activeBrokerConn.kind !== 'paper'
      ? 'Broker'
      : feedLive
        ? `Live${feedIssueCount}`
        : feedFailed > 0
          ? `${feedFailed} feed ${feedFailed === 1 ? 'issue' : 'issues'}`
          : 'Simulated'
  const sessionOpen = marketState(instrument.cls) === 'open'
  const sessionBadge =
    instrument.cls === 'Crypto'
      ? 'Crypto 24/7'
      : `${instrument.cls === 'Stocks' ? 'US cash' : instrument.cls} ${sessionOpen ? 'open' : 'closed'}`
  const sessionTitle = sessionOpen ? `${instrument.cls} market is open` : closedNote(instrument.cls)

  // The FX fix is published daily, so age it against the session guard but not
  // the feed-health card, or a healthy desk would always look stale.
  const staleQuotes = engine.instruments.filter(
    (ins) =>
      ins.live &&
      ins.source !== 'open.er-api' &&
      quoteStale(ins, now, settings.limits.maxQuoteAgeSec * 1000),
  ).length
  const feedHealth: FeedHealth = {
    at: quoteFeed.at,
    live: quoteFeed.live,
    stale: staleQuotes,
    sources: quoteFeed.sources,
    failed: quoteFeed.failed,
    stream: streamStatus,
    equities: equityStatus,
    bridge: bridgeStatus,
    bridgeConfigured: Boolean(settings.streamUrl.trim()),
  }

  // The risk governor, evaluated from live state so the banner and the scan
  // loop always agree. Only entries are ever blocked; exits keep running.
  const records = strategyRecords(tradeHistory)
  const dayAnchor = rollDay(governor, equity, now)
  const armedModel = STRATEGIES.find((s) => s.id === bot.strategy) ?? STRATEGIES[0]
  const tradesToday = entriesToday(tradeHistory, now, 'all')
  const losingStreak = consecutiveLosses(tradeHistory)
  const grossExposure = riskRows.reduce((sum, row) => sum + Math.abs(row.value), 0)
  const grossPct = equity > 0 ? (grossExposure / equity) * 100 : 0
  const riskBlocks = evaluateRisk({
    equity,
    startEquity: dayAnchor.startEquity,
    exposurePct: grossPct,
    positions: riskRows.length,
    tradesToday,
    losingStreak,
    strategy: { id: armedModel.id, name: armedModel.name, record: records[armedModel.id] },
    auto: !settings.requireApproval,
    limits: settings.limits,
  })
  riskBlocksRef.current = riskBlocks
  dayAnchorRef.current = dayAnchor
  const dayChangePct = dayAnchor.startEquity > 0 ? (equity / dayAnchor.startEquity - 1) * 100 : 0

  /**
   * Routes orders to a venue and remembers it for the asset class of the
   * instrument on screen, so the next instrument of that class opens on it.
   * A venue that does not list the instrument is never remembered.
   */
  const routeBroker = useCallback(
    (id: string) => {
      activeBrokerRef.current = id
      setActiveBroker(id)
      const conn = brokersRef.current.find((b) => b.id === id)
      const current = engine.get(selectedRef.current) ?? engine.instruments[0]
      if (!conn || !current) return
      if (conn.kind !== 'paper' && !venueSymbol(conn.kind, current.symbol)) return
      if (routesRef.current[current.cls] === id) return
      const next = { ...routesRef.current, [current.cls]: id }
      routesRef.current = next
      setRoutes(next)
    },
    [engine],
  )

  // Switching instruments picks up the venue remembered for their asset class.
  useEffect(() => {
    selectedRef.current = selected
    const current = selectedInstrument
    if (!current) return
    const usable = (conn: BrokerConnection | undefined) =>
      Boolean(conn && (conn.kind === 'paper' || venueSymbol(conn.kind, current.symbol)))
    const preferredId = routesRef.current[current.cls]
    const preferred = brokersRef.current.find((b) => b.id === preferredId)
    let target: string | undefined
    if (usable(preferred)) target = preferred!.id
    else if (!usable(brokersRef.current.find((b) => b.id === activeBrokerRef.current))) {
      target = PAPER_BROKER_ID
    }
    if (!target || target === activeBrokerRef.current) return
    activeBrokerRef.current = target
    setActiveBroker(target)
  }, [selected, engine, selectedInstrument])

  const placeOrder = useCallback(
    async (
      symbol: string,
      side: Side,
      qty: number,
      type: OrderType,
      limit: number,
      /** The setup behind a reviewed order, kept with the fill. */
      setup?: {
        strategy: StrategyId
        indicators?: IndicatorReading[]
        stopLoss?: number
        takeProfit?: number
        proposalId?: string
      },
      /**
       * Who originated the order. An approved bot proposal is still a bot entry
       * for the daily entry cap, so it must not be booked as manual.
       */
      origin: 'manual' | 'bot' = 'manual',
      intent?: OrderIntent,
    ): Promise<
      | { ok: true; accepted?: boolean; message?: string }
      | { ok: false; error: string; uncertain?: boolean }
    > => {
      const ins = engine.get(symbol)
      if (!ins) return { ok: false, error: `${symbol} is not a listed instrument.` }
      const isOption = intent?.kind === 'option'
      const isShort = intent?.kind === 'spot' && intent.direction === 'short'
      if (isOption && activeBrokerConn.kind !== 'paper') {
        return { ok: false, error: 'Paper options are only available on the paper ledger.' }
      }
      if (isShort && activeBrokerConn.kind !== 'paper') {
        return { ok: false, error: 'Short entries are only available on the paper ledger.' }
      }
      if (activeBrokerConn.kind !== 'paper' && !venueSymbol(activeBrokerConn.kind, ins.symbol)) {
        return {
          ok: false,
          error: `${activeBrokerConn.label} does not list ${ins.symbol}. Switch to the paper ledger.`,
        }
      }
      if (!Number.isFinite(qty) || qty <= 0)
        return { ok: false, error: 'Enter a quantity above zero.' }
      if (side === 'sell' && pendingBrokerExitsRef.current.has(ins.symbol)) {
        return {
          ok: false,
          error:
            'A venue exit for this symbol is still awaiting confirmation. Reconcile it before retrying.',
        }
      }
      if (type === 'market' && routingRef.current) {
        return { ok: false, error: 'A broker order is still being processed. Try again shortly.' }
      }
      const routedExternally = activeBrokerConn.kind !== 'paper'
      if (type === 'market' && routedExternally) {
        const maxAge = settingsRef.current.limits.maxQuoteAgeSec * 1000
        if (!ins.live || ins.quoteKind === 'snapshot' || quoteStale(ins, Date.now(), maxAge)) {
          return {
            ok: false,
            error:
              'A fresh streaming live quote is required before sending an order to this broker.',
          }
        }
      }
      if (type === 'limit') {
        if (!Number.isFinite(limit) || limit <= 0) {
          return { ok: false, error: 'Enter a limit price above zero.' }
        }
        if (!validExitLevels(side, limit, setup?.stopLoss, setup?.takeProfit)) {
          return {
            ok: false,
            error: 'The stop and target are on the wrong side of the limit price.',
          }
        }
        if (activeBrokerConn.kind !== 'paper') {
          return {
            ok: false,
            error: `${activeBrokerConn.label} only accepts market orders here. Switch to the paper ledger for a resting limit order.`,
          }
        }
        const orderOption: OptionContract | undefined =
          isOption && intent?.kind === 'option'
            ? {
                underlying: ins.symbol,
                type: intent.optionType,
                strike: intent.strike,
                expiry: intent.expiry,
              }
            : undefined
        if (orderOption && !(orderOption.expiry > Date.now())) {
          return { ok: false, error: 'Choose a future expiry for this option.' }
        }
        const order: WorkingOrder = {
          id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          ts: Date.now(),
          symbol: ins.symbol,
          side,
          qty,
          limit,
          status: 'working',
          broker: activeBrokerConn.kind === 'paper' ? 'paper' : activeBrokerConn.label,
          note: '',
          stopLoss: setup?.stopLoss,
          takeProfit: setup?.takeProfit,
          ...(orderOption ? { option: orderOption } : {}),
          ...(isShort ? { direction: 'short' as const } : {}),
          ...(setup?.strategy ? { strategy: setup.strategy } : {}),
          ...(setup?.indicators ? { indicators: setup.indicators } : {}),
          ...(setup?.proposalId ? { proposalId: setup.proposalId } : {}),
        }
        const next = [order, ...ordersRef.current].slice(0, 40)
        ordersRef.current = next
        setOrders(next)
        return { ok: true }
      }

      if (isOption && intent?.kind === 'option') {
        const contract: OptionContract = {
          underlying: ins.symbol,
          type: intent.optionType,
          strike: intent.strike,
          expiry: intent.expiry,
        }
        const premium = optionMarkWithProvider(contract, ins.price, ins.vol)
        if (!(premium > 0)) {
          return {
            ok: false,
            error: 'The model priced this option at zero; move the strike closer.',
          }
        }
        const key = optionKey(contract)
        const existing = optionsOf(portfolioRef.current)[key]
        const closing = side === 'buy' ? existing?.side === 'short' : existing?.side === 'long'
        const result = applyOptionOrder(portfolioRef.current, contract, side, qty, premium, {
          underlyingPrice: ins.price,
        })
        if (!result.ok) return { ok: false, error: result.error }
        const verb = closing
          ? side === 'buy'
            ? 'Bought to close'
            : 'Sold to close'
          : side === 'buy'
            ? 'Bought'
            : 'Wrote'
        const fill: Fill = {
          id: `${Date.now()}-${ins.symbol}-option`,
          ts: Date.now(),
          symbol: ins.symbol,
          side,
          qty,
          price: premium,
          source: origin,
          reason: `${verb} ${qty} ${optionContractLabel(contract)} paper option`,
          pnl: result.pnl,
          action: closing ? 'close' : 'open',
          option: contract,
          ...(setup?.strategy ? { strategy: setup.strategy } : {}),
          ...(setup?.indicators ? { indicators: setup.indicators } : {}),
          ...(setup?.stopLoss ? { stopLoss: setup.stopLoss } : {}),
          ...(setup?.takeProfit ? { takeProfit: setup.takeProfit } : {}),
          ...(setup?.proposalId ? { proposalId: setup.proposalId } : {}),
        }
        portfolioRef.current = result.portfolio
        setPortfolio(result.portfolio)
        recordFills([fill])
        syncExits(result.portfolio, [fill])
        logEvent({
          kind: 'trade',
          subject: ins.symbol,
          detail: fill.reason,
        })
        return { ok: true }
      }

      if (isShort) {
        const result = applyShortOrder(portfolioRef.current, ins.symbol, ins.price, side, qty)
        if (!result.ok) return { ok: false, error: result.error }
        const fill: Fill = {
          id: `${Date.now()}-${ins.symbol}-short`,
          ts: Date.now(),
          symbol: ins.symbol,
          side,
          qty,
          price: ins.price,
          source: origin,
          reason:
            side === 'sell'
              ? `Opened ${qty} ${ins.symbol} short at market`
              : `Covered ${qty} ${ins.symbol} short at market`,
          pnl: result.pnl,
          direction: 'short',
          action: side === 'sell' ? 'open' : 'close',
          ...(setup?.strategy ? { strategy: setup.strategy } : {}),
          ...(setup?.indicators ? { indicators: setup.indicators } : {}),
          ...(setup?.stopLoss ? { stopLoss: setup.stopLoss } : {}),
          ...(setup?.takeProfit ? { takeProfit: setup.takeProfit } : {}),
          ...(setup?.proposalId ? { proposalId: setup.proposalId } : {}),
        }
        portfolioRef.current = result.portfolio
        setPortfolio(result.portfolio)
        recordFills([fill])
        syncExits(result.portfolio, [fill])
        logEvent({ kind: 'trade', subject: ins.symbol, detail: fill.reason })
        return { ok: true }
      }

      if (
        type === 'market' &&
        !validExitLevels(side, ins.price, setup?.stopLoss, setup?.takeProfit)
      ) {
        return {
          ok: false,
          error: 'The stop and target are on the wrong side of the current price.',
        }
      }
      const preview = applyOrder(portfolioRef.current, ins.symbol, ins.price, side, qty)
      if (!preview.ok) return preview

      let fillQty = qty
      let fillPrice = ins.price
      let fillId: string | undefined
      const markUncertain = () => {
        if (!routedExternally) return
        if (side === 'sell') {
          pendingBrokerExitsRef.current.add(ins.symbol)
          return
        }
        approvalReservationsRef.current.set(
          `uncertain-${Date.now()}-${ins.symbol}-${Math.random().toString(36).slice(2, 6)}`,
          {
            assetClass: ins.cls,
            symbol: ins.symbol,
            notional: fillQty * fillPrice,
            opensPosition: !(portfolioRef.current.holdings[ins.symbol]?.qty > 0),
            expiresAt: Date.now() + BROKER_RESERVATION_TTL_MS,
          },
        )
      }
      if (routedExternally) routingRef.current = true
      try {
        if (routedExternally) {
          const routed = await submitBrokerOrder(activeBrokerConn, {
            symbol: ins.symbol,
            side,
            qty,
            price: ins.price,
          })
          const nextBrokers = brokersRef.current.map((b) =>
            b.id === activeBrokerConn.id
              ? {
                  ...b,
                  message: routed.message,
                  checkedAt: Date.now(),
                  status: routed.ok ? b.status : ('error' as const),
                }
              : b,
          )
          brokersRef.current = nextBrokers
          setBrokers(nextBrokers)
          if (!routed.ok) {
            const uncertain = routed.status === 'unknown'
            if (uncertain) markUncertain()
            logEvent({ kind: 'order', subject: ins.symbol, detail: routed.message })
            if (uncertain && origin !== 'bot') {
              stopAutoForReconciliation(
                'A manual or scripted venue order could not be confirmed. Auto scanning was stopped until reconciliation.',
              )
            }
            return { ok: false, error: routed.message, uncertain }
          }
          if (routed.status === 'accepted') {
            if (side === 'sell') pendingBrokerExitsRef.current.add(ins.symbol)
            if (side === 'buy' && origin === 'manual') {
              approvalReservationsRef.current.set(
                `manual-${Date.now()}-${ins.symbol}-${Math.random().toString(36).slice(2, 6)}`,
                {
                  assetClass: ins.cls,
                  symbol: ins.symbol,
                  notional: qty * ins.price,
                  opensPosition: !(portfolioRef.current.holdings[ins.symbol]?.qty > 0),
                  expiresAt: Date.now() + BROKER_RESERVATION_TTL_MS,
                },
              )
            }
            logEvent({ kind: 'order', subject: ins.symbol, detail: routed.message })
            if (origin !== 'bot') {
              stopAutoForReconciliation(
                'A manual or scripted venue order was accepted without a confirmed fill. Auto scanning was stopped until reconciliation.',
              )
            }
            return { ok: true, accepted: true, message: routed.message }
          }
          if (!routed.filledQty || !routed.averagePrice) {
            const message =
              'The venue response lacked confirmed fill details. Check the venue before retrying.'
            markUncertain()
            logEvent({ kind: 'order', subject: ins.symbol, detail: message })
            if (origin !== 'bot') {
              stopAutoForReconciliation(
                'A manual or scripted venue order could not be confirmed. Auto scanning was stopped until reconciliation.',
              )
            }
            return { ok: false, error: message, uncertain: true }
          }
          fillQty = routed.filledQty
          // Use the venue's per-order average fill instead of a position-level
          // average that may include earlier trades.
          fillPrice = routed.averagePrice
          fillId = routed.orderId
          if (routed.status === 'partial') {
            logEvent({
              kind: 'order',
              subject: ins.symbol,
              detail: `${routed.message} The remaining quantity is not tracked here; reconcile it at the venue.`,
            })
          }
        }

        if (!validExitLevels(side, fillPrice, setup?.stopLoss, setup?.takeProfit)) {
          return {
            ok: false,
            error: 'The fill price moved past the stop or target; the order was not booked.',
          }
        }
        const result = applyOrder(portfolioRef.current, ins.symbol, fillPrice, side, fillQty)
        if (!result.ok) {
          const message = routedExternally
            ? `The venue confirmed a fill, but it could not be booked locally: ${result.error}. Reconcile before retrying.`
            : result.error
          if (routedExternally) {
            logEvent({ kind: 'order', subject: ins.symbol, detail: message })
            if (origin !== 'bot') {
              stopAutoForReconciliation(
                'A manual or scripted venue fill could not be booked locally. Auto scanning was stopped until reconciliation.',
              )
            }
            if (side === 'sell') {
              pendingBrokerExitsRef.current.add(ins.symbol)
            } else {
              approvalReservationsRef.current.set(
                `unbooked-${Date.now()}-${ins.symbol}-${Math.random().toString(36).slice(2, 6)}`,
                {
                  assetClass: ins.cls,
                  symbol: ins.symbol,
                  notional: fillQty * fillPrice,
                  opensPosition: !(portfolioRef.current.holdings[ins.symbol]?.qty > 0),
                  expiresAt: Date.now() + BROKER_RESERVATION_TTL_MS,
                },
              )
            }
          }
          return { ok: false, error: message, uncertain: routedExternally }
        }

        const fill: Fill = {
          id: fillId ? `broker-${fillId}` : `${Date.now()}-${ins.symbol}-${side}`,
          ts: Date.now(),
          symbol: ins.symbol,
          side,
          qty: fillQty,
          price: fillPrice,
          source: origin,
          reason:
            activeBrokerConn.kind === 'paper'
              ? side === 'buy'
                ? 'Market buy placed by you'
                : 'Market sell placed by you'
              : `Confirmed fill by ${activeBrokerConn.label}`,
          pnl: result.pnl,
          strategy: setup?.strategy,
          indicators: setup?.indicators,
          stopLoss: setup?.stopLoss,
          takeProfit: setup?.takeProfit,
          proposalId: setup?.proposalId,
          action: side === 'buy' ? 'open' : 'close',
        }
        if (side === 'sell') pendingBrokerExitsRef.current.delete(ins.symbol)
        portfolioRef.current = result.portfolio
        setPortfolio(result.portfolio)
        recordFills([fill])
        syncExits(result.portfolio, [fill])
        return { ok: true }
      } finally {
        persistPendingBroker()
        if (routedExternally) routingRef.current = false
      }
    },
    [
      engine,
      activeBrokerConn,
      logEvent,
      persistPendingBroker,
      stopAutoForReconciliation,
      syncExits,
      recordFills,
    ],
  )

  /** Executes a batch of auto-desk setups immediately, or parks it for approval. */
  const executeDeskSetups = useCallback(
    async (setups: Proposal[], mode: 'auto' | 'approval' | 'mixed') => {
      if (setups.length === 0) {
        return { ok: false as const, error: 'No setups were prepared.' }
      }

      const ready = setups.filter((proposal) => {
        const summary = reviewSummary(proposal.reviews)
        return summary.complete && !summary.blocked
      })
      const green = ready.filter((proposal) => deskIsGreen(proposal.reviews))
      const queue = (items: Proposal[]) => {
        if (items.length === 0) return 0
        const pendingSymbols = new Set(
          proposalsRef.current
            .filter((proposal) => proposal.status === 'pending')
            .map((proposal) => proposal.symbol),
        )
        const fresh = items.filter((proposal) => {
          if (pendingSymbols.has(proposal.symbol)) return false
          pendingSymbols.add(proposal.symbol)
          return true
        })
        if (fresh.length === 0) return 0
        const now = Date.now()
        const queued = fresh.map((proposal, index) => ({
          ...proposal,
          id: `agent-${now}-${index}-${proposal.symbol}`,
          ts: now,
          status: 'pending' as const,
        }))
        const next = [...queued, ...proposalsRef.current].slice(0, 40)
        proposalsRef.current = next
        setProposals(next)
        logEvent({
          kind: 'order',
          detail: `Agent desk queued ${queued.length} setup${queued.length === 1 ? '' : 's'} for approval.`,
        })
        return queued.length
      }

      if (mode === 'approval') {
        if (ready.length === 0) {
          return { ok: false as const, error: reviewBlockReason(setups[0]?.reviews) }
        }
        const queued = queue(ready)
        if (queued === 0) {
          return {
            ok: false as const,
            error: 'Those setups are already waiting for approval.',
          }
        }
        setSettings((prev) => {
          const withApproval = { ...prev, requireApproval: true }
          saveSettings(withApproval)
          settingsRef.current = withApproval
          return withApproval
        })
        return {
          ok: true as const,
          message: `Queued ${queued} setup${queued === 1 ? '' : 's'} for approval. Auto execution is paused while you review them.`,
        }
      }

      if (mode === 'mixed' && green.length === 0) {
        if (ready.length === 0) {
          return { ok: false as const, error: reviewBlockReason(setups[0]?.reviews) }
        }
        const queued = queue(ready)
        if (queued === 0) {
          return {
            ok: false as const,
            error: 'Those setups are already waiting for approval.',
          }
        }
        return {
          ok: true as const,
          message: `No unanimous setup to fill. Queued ${queued} reviewed setup${queued === 1 ? '' : 's'} for approval.`,
        }
      }

      if (green.length === 0) {
        return {
          ok: false as const,
          error:
            'Auto execution needs five approves on each setup. Queue the batch for approval instead.',
        }
      }
      if (green.length < setups.length) {
        logEvent({
          kind: 'block',
          detail: `Auto desk skipped ${setups.length - green.length} setup${setups.length - green.length === 1 ? '' : 's'} without a unanimous review.`,
        })
      }

      let executed = 0
      let accepted = 0
      let uncertain = 0
      const failures: string[] = []
      const now = Date.now()
      const entriesBefore = entriesToday(historyRef.current, now)
      const routedToVenue = activeBrokerConn.kind !== 'paper'
      const activeReservations = [...approvalReservationsRef.current.values()].filter(
        (entry) => entry.expiresAt > now,
      )
      const reservedSymbols = new Set(activeReservations.map((entry) => entry.symbol))
      const approvalReservedClass = new Map<AssetClass, number>()
      for (const entry of activeReservations) {
        approvalReservedClass.set(
          entry.assetClass,
          (approvalReservedClass.get(entry.assetClass) ?? 0) + entry.notional,
        )
      }
      const approvalReservedExposure = activeReservations.reduce(
        (sum, entry) => sum + entry.notional,
        0,
      )
      const approvalReservedPositions = activeReservations.filter(
        (entry) => entry.opensPosition,
      ).length
      let reservedExposure = 0
      let reservedPositions = 0
      let reservedTrades = 0
      const reservedClass = new Map<AssetClass, number>()
      const stopForReconciliation = () => {
        const stopped = { ...botRef.current, running: false }
        botRef.current = stopped
        setBot(stopped)
        setSettings((prev) => {
          const withApproval = { ...prev, requireApproval: true }
          saveSettings(withApproval)
          settingsRef.current = withApproval
          return withApproval
        })
      }

      for (const proposal of green) {
        const instrument = engine.get(proposal.symbol)
        if (!instrument) {
          failures.push(`${proposal.symbol}: not a listed instrument`)
          continue
        }
        if (reservedSymbols.has(proposal.symbol)) {
          failures.push(`${proposal.symbol}: a venue buy is still awaiting confirmation`)
          continue
        }
        const drift = Math.abs(instrument.price / proposal.price - 1) * 100
        if (drift > settingsRef.current.maxDriftPct) {
          failures.push(`${proposal.symbol}: price moved ${drift.toFixed(2)}% since the setup`)
          continue
        }

        const holdings = Object.entries(portfolioRef.current.holdings).filter(
          ([, held]) => held.qty > 1e-8,
        )
        const currentExposure = holdings.reduce((sum, [symbol, held]) => {
          const heldInstrument = engine.get(symbol)
          return heldInstrument ? sum + held.qty * heldInstrument.price : sum
        }, 0)
        const currentClassExposure = holdings.reduce((sum, [symbol, held]) => {
          const heldInstrument = engine.get(symbol)
          return heldInstrument?.cls === instrument.cls
            ? sum + held.qty * heldInstrument.price
            : sum
        }, 0)
        const opensPosition = !(portfolioRef.current.holdings[proposal.symbol]?.qty > 1e-8)
        const proposedNotional = proposal.qty * instrument.price
        const gate = checkBotEntry({
          instrument,
          proposedNotional,
          currentClassExposure,
          reservedClassExposure:
            (reservedClass.get(instrument.cls) ?? 0) +
            (approvalReservedClass.get(instrument.cls) ?? 0),
          currentExposure,
          reservedExposure: reservedExposure + approvalReservedExposure,
          currentPositions: holdings.length,
          reservedPositions: reservedPositions + approvalReservedPositions,
          tradesToday: entriesBefore + executed,
          reservedTradesToday: reservedTrades + activeReservations.length,
          opensPosition,
          equity: equityOf(portfolioRef.current),
          limits: settingsRef.current.limits,
          riskBlocks: riskBlocksRef.current.filter((block) => block.code !== 'graduation'),
          now,
          requiresVerifiedHistory: routedToVenue || settingsRef.current.requireRealData,
          requiresRealQuote: settingsRef.current.requireRealData,
          requiresLiveQuote: routedToVenue,
        })
        if (gate) {
          logEvent({ kind: gate.kind, subject: proposal.symbol, detail: gate.reason })
          failures.push(`${proposal.symbol}: ${gate.reason}`)
          continue
        }

        const strategy = proposal.strategy ?? botRef.current.strategy
        const result = await placeOrder(
          proposal.symbol,
          proposal.side,
          proposal.qty,
          'market',
          0,
          {
            strategy,
            indicators: proposal.indicators,
            stopLoss: proposal.stopLoss,
            takeProfit: proposal.takeProfit,
            proposalId: proposal.id,
          },
          'bot',
        )
        if (result.ok) {
          if (result.accepted) {
            accepted += 1
            if (proposal.side === 'buy') {
              approvalReservationsRef.current.set(
                `desk-${Date.now()}-${proposal.symbol}-${Math.random().toString(36).slice(2, 6)}`,
                {
                  assetClass: instrument.cls,
                  symbol: proposal.symbol,
                  notional: proposedNotional,
                  opensPosition,
                  expiresAt: Date.now() + BROKER_RESERVATION_TTL_MS,
                },
              )
              reservedSymbols.add(proposal.symbol)
            }
            reservedExposure += proposedNotional
            reservedClass.set(
              instrument.cls,
              (reservedClass.get(instrument.cls) ?? 0) + proposedNotional,
            )
            if (opensPosition) reservedPositions += 1
            reservedTrades += 1
          } else {
            executed += 1
          }
        } else {
          failures.push(`${proposal.symbol}: ${result.error}`)
          if (result.uncertain) {
            uncertain += 1
            reservedSymbols.add(proposal.symbol)
            reservedExposure += proposedNotional
            reservedClass.set(
              instrument.cls,
              (reservedClass.get(instrument.cls) ?? 0) + proposedNotional,
            )
            if (opensPosition) reservedPositions += 1
            reservedTrades += 1
          }
        }
      }

      persistPendingBroker()
      const queued =
        mode === 'mixed' ? queue(ready.filter((proposal) => !deskIsGreen(proposal.reviews))) : 0
      const acceptedNote =
        accepted > 0
          ? ` ${accepted} venue order${accepted === 1 ? '' : 's'} accepted but not confirmed; auto desk stays off until you confirm the fill.`
          : ''
      if (uncertain > 0) {
        stopForReconciliation()
        logEvent({
          kind: 'trade',
          detail: `Venue outcome for ${uncertain} order${uncertain === 1 ? '' : 's'} could not be confirmed. Auto execution was stopped until reconciliation.`,
        })
        return {
          ok: true as const,
          message:
            `${executed > 0 ? `Filled ${executed} setup${executed === 1 ? '' : 's'}.` : ''}${queued > 0 ? ` Queued ${queued} reviewed setup${queued === 1 ? '' : 's'} for approval.` : ''} ${uncertain} venue order${uncertain === 1 ? '' : 's'} could not be confirmed; auto desk stays off until reconciliation.${acceptedNote}${failures.length > 0 ? ` Check: ${failures.slice(0, 2).join(' · ')}` : ''}`.trim(),
        }
      }
      if (executed === 0) {
        if (accepted > 0) {
          stopForReconciliation()
          logEvent({
            kind: 'trade',
            detail: `Venue accepted ${accepted} order${accepted === 1 ? '' : 's'} without a confirmed fill. Auto execution was stopped until reconciliation.`,
          })
          return {
            ok: true as const,
            message: `Venue accepted ${accepted} order${accepted === 1 ? '' : 's'}.${queued > 0 ? ` Queued ${queued} reviewed setup${queued === 1 ? '' : 's'} for approval.` : ''} Auto desk stays off until you confirm the fill.`,
          }
        }
        if (queued > 0) {
          return {
            ok: true as const,
            message: `Could not fill a unanimous setup${failures.length > 0 ? ` (${failures[0]})` : ''}. Queued ${queued} reviewed setup${queued === 1 ? '' : 's'} for approval.`,
          }
        }
        return {
          ok: false as const,
          error: failures[0] ?? 'The auto desk could not fill any of the prepared setups.',
        }
      }

      if (accepted > 0) {
        stopForReconciliation()
        logEvent({
          kind: 'trade',
          detail: `Agent desk filled ${executed}/${green.length} setups; ${accepted} venue order${accepted === 1 ? '' : 's'} await confirmation. Auto scanning was stopped until reconciliation.`,
        })
        return {
          ok: true as const,
          message: `Filled ${executed}/${green.length} unanimous setup${green.length === 1 ? '' : 's'}.${queued > 0 ? ` Queued ${queued} reviewed setup${queued === 1 ? '' : 's'} for approval.` : ''}${acceptedNote}${failures.length > 0 ? ` Failed: ${failures.slice(0, 2).join(' · ')}` : ''}`,
        }
      }

      const next = { ...botRef.current, strategyMode: 'market-fit' as const, running: true }
      botRef.current = next
      setBot(next)
      setSettings((prev) => {
        const withAuto = { ...prev, requireApproval: false }
        saveSettings(withAuto)
        settingsRef.current = withAuto
        return withAuto
      })
      logEvent({
        kind: 'trade',
        detail: `Agent desk filled ${executed}/${green.length} setups${queued > 0 ? ` and queued ${queued} for approval` : ''}, then armed market-fit auto scanning.`,
      })
      return {
        ok: true as const,
        message: `Filled ${executed}/${green.length} unanimous setup${green.length === 1 ? '' : 's'}${queued > 0 ? ` and queued ${queued} for approval` : ''}. Auto desk is live and scanning the enabled markets for more within your risk settings.${failures.length > 0 ? ` Failed: ${failures.slice(0, 2).join(' · ')}` : ''}`,
      }
    },
    [activeBrokerConn, engine, equityOf, logEvent, persistPendingBroker, placeOrder],
  )

  /**
   * The one reviewed-order path used by the ticket, generated scripts and the
   * in-page API. It records/reuses the five-agent review, enforces the block,
   * places the order with the reviewed levels and settles the review on failure.
   */
  const reviewAndPlace = useCallback(
    async (
      symbol: string,
      side: Side,
      qty: number,
      type: OrderType,
      limit: number,
      setup?: {
        strategy: StrategyId
        indicators?: IndicatorReading[]
        stopLoss?: number
        takeProfit?: number
        proposalId?: string
      },
      prepared?: Proposal,
      intent?: OrderIntent,
    ): Promise<
      | {
          ok: true
          accepted?: boolean
          message?: string
          reviews?: ProposalReview[]
          levels?: { stopLoss: number; takeProfit: number; rr: number }
        }
      | {
          ok: false
          error: string
          blocked?: boolean
          reviews?: ProposalReview[]
          levels?: { stopLoss: number; takeProfit: number; rr: number }
        }
    > => {
      const reviewed =
        prepared ??
        reviewManualOrder(
          symbol,
          side,
          qty,
          type,
          limit,
          setup as
            | {
                strategy: StrategyId
                indicators?: IndicatorReading[]
                stopLoss?: number
                takeProfit?: number
              }
            | undefined,
          intent,
        )
      if (!reviewed) return placeOrder(symbol, side, qty, type, limit, setup, 'manual', intent)
      if (prepared) recordAgentOpinion(prepared)
      const summary = reviewSummary(reviewed.reviews)
      const blocked = summary.blocked || !summary.complete
      const levels =
        reviewed.stopLoss && reviewed.takeProfit
          ? {
              stopLoss: reviewed.stopLoss,
              takeProfit: reviewed.takeProfit,
              rr: reviewed.rr ?? 0,
            }
          : undefined
      if (blocked) {
        settleAgentOpinion(reviewed.id, 'blocked')
        return {
          ok: false,
          error: reviewBlockReason(reviewed.reviews),
          blocked: true,
          reviews: reviewed.reviews,
          levels,
        }
      }
      if (!prepared) {
        const ins = engine.get(symbol)
        const gate = ins ? manualEntryRisk(reviewed, ins) : null
        if (gate) {
          settleAgentOpinion(reviewed.id, 'blocked')
          return {
            ok: false,
            error: gate.reason,
            blocked: true,
            reviews: reviewed.reviews,
            levels,
          }
        }
      }
      const result = await placeOrder(
        symbol,
        side,
        qty,
        type,
        limit,
        {
          ...setup,
          strategy: setup?.strategy ?? reviewed.strategy ?? botRef.current.strategy,
          stopLoss: reviewed.stopLoss ?? setup?.stopLoss,
          takeProfit: reviewed.takeProfit ?? setup?.takeProfit,
          proposalId: reviewed.id,
        },
        'manual',
        intent,
      )
      if (!result.ok) settleAgentOpinion(reviewed.id, 'expired')
      return { ...result, reviews: reviewed.reviews, levels }
    },
    [engine, manualEntryRisk, placeOrder, reviewManualOrder],
  )

  const submitOrder = useCallback(
    async (
      side: Side,
      qty: number,
      type: OrderType,
      limit: number,
      setup?: {
        strategy: StrategyId
        indicators: IndicatorReading[]
        stopLoss?: number
        takeProfit?: number
        proposalId?: string
      },
      intent?: OrderIntent,
    ): Promise<
      | {
          ok: true
          reviews?: ProposalReview[]
          levels?: { stopLoss: number; takeProfit: number; rr: number }
        }
      | {
          ok: false
          error: string
          reviews?: ProposalReview[]
          levels?: { stopLoss: number; takeProfit: number; rr: number }
        }
    > => {
      const outcome = await reviewAndPlace(
        selected,
        side,
        qty,
        type,
        limit,
        setup,
        undefined,
        intent,
      )
      if (outcome.reviews) {
        const summary = reviewSummary(outcome.reviews)
        logEvent({
          kind: !outcome.ok && outcome.blocked ? 'block' : 'order',
          subject: selected,
          detail:
            !outcome.ok && outcome.blocked
              ? outcome.error
              : `Desk review released the manual entry: ${summary.approve} approve · ${summary.revise} revise · 0 reject.`,
        })
      }
      return outcome
    },
    [logEvent, reviewAndPlace, selected],
  )

  const closeSymbol = useCallback(
    async (symbol: string, qty?: number): Promise<{ ok: true } | { ok: false; error: string }> => {
      const held = portfolioRef.current.holdings[symbol]
      if (!held) return { ok: false, error: `No open position in ${symbol}.` }
      const size = qty ?? held.qty
      if (!(size > 0) || size > held.qty + 1e-9) {
        return { ok: false, error: 'Close quantity exceeds the open position.' }
      }
      return placeOrder(symbol, 'sell', size, 'market', 0)
    },
    [placeOrder],
  )

  const closeShort = useCallback(
    async (symbol: string, qty?: number): Promise<{ ok: true } | { ok: false; error: string }> => {
      const short = shortsOf(portfolioRef.current)[symbol]
      if (!short) return { ok: false, error: `No open short in ${symbol}.` }
      const size = qty ?? short.qty
      if (!(size > 0) || size > short.qty + 1e-9) {
        return { ok: false, error: 'Cover quantity exceeds the open short.' }
      }
      return placeOrder(symbol, 'buy', size, 'market', 0, undefined, 'manual', {
        kind: 'spot',
        direction: 'short',
      })
    },
    [placeOrder],
  )

  const closeOption = useCallback(
    async (key: string, qty?: number): Promise<{ ok: true } | { ok: false; error: string }> => {
      const option = optionsOf(portfolioRef.current)[key]
      if (!option) return { ok: false, error: 'That option position is already closed.' }
      const size = qty ?? option.qty
      if (!(size > 0) || size > option.qty + 1e-9) {
        return { ok: false, error: 'Close quantity exceeds the open option.' }
      }
      return placeOrder(
        option.underlying,
        option.side === 'long' ? 'sell' : 'buy',
        size,
        'market',
        0,
        undefined,
        'manual',
        {
          kind: 'option',
          optionType: option.type,
          strike: option.strike,
          expiry: option.expiry,
        },
      )
    },
    [placeOrder],
  )

  /** Cash-settles a long paper option early at its intrinsic value. */
  const exerciseOption = useCallback(
    async (key: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const option = optionsOf(portfolioRef.current)[key]
      if (!option) return { ok: false, error: 'That option position is already closed.' }
      if (option.side !== 'long') {
        return { ok: false, error: 'Only long options can be exercised from this desk.' }
      }
      if (!(option.expiry > Date.now())) {
        return { ok: false, error: 'That option has expired; the desk will settle it at expiry.' }
      }
      const ins = engine.get(option.underlying)
      if (!ins || !(ins.price > 0)) {
        return { ok: false, error: `No live ${option.underlying} quote for exercise.` }
      }
      const intrinsic = optionIntrinsic(ins.price, option.strike, option.type)
      if (!(intrinsic > 0)) {
        return { ok: false, error: 'That option is out of the money; exercise would be worthless.' }
      }
      const result = applyOptionOrder(portfolioRef.current, option, 'sell', option.qty, intrinsic, {
        force: true,
        underlyingPrice: ins.price,
      })
      if (!result.ok) return { ok: false, error: result.error }
      const fill: Fill = {
        id: `${Date.now()}-${option.underlying}-exercise`,
        ts: Date.now(),
        symbol: option.underlying,
        side: 'sell',
        qty: option.qty,
        price: intrinsic,
        source: 'manual',
        reason: `Exercised ${optionContractLabel(option)} at intrinsic ${fmtPrice(intrinsic, 4)}`,
        pnl: result.pnl,
        action: 'close',
        option: {
          underlying: option.underlying,
          type: option.type,
          strike: option.strike,
          expiry: option.expiry,
        },
      }
      portfolioRef.current = result.portfolio
      setPortfolio(result.portfolio)
      recordFills([fill])
      syncExits(result.portfolio, [fill])
      logEvent({ kind: 'trade', subject: option.underlying, detail: fill.reason })
      return { ok: true }
    },
    [engine, logEvent, recordFills, syncExits],
  )

  const closePositionRow = useCallback(
    (row: PositionRow) => {
      if (row.key.startsWith('option-')) void closeOption(row.key.slice('option-'.length))
      else if (row.key.startsWith('short-')) void closeShort(row.symbol)
      else void closeSymbol(row.symbol)
    },
    [closeOption, closeShort, closeSymbol],
  )

  const closeAllPositions = () => {
    if (positionRows.length === 0) return
    if (
      !window.confirm(
        `Close all ${positionRows.length} open position${positionRows.length === 1 ? '' : 's'} at market?`,
      )
    ) {
      return
    }
    for (const row of positionRows) closePositionRow(row)
    logEvent({
      kind: 'order',
      detail: `Close-all requested for ${positionRows.length} position${positionRows.length === 1 ? '' : 's'}.`,
    })
  }

  /** Records a proposal's outcome with a line explaining it. */
  const settleProposal = useCallback((id: string, status: Proposal['status'], note: string) => {
    // Update the ref with the state so a fast second click cannot approve the
    // same proposal again before React commits the status change.
    const next = proposalsRef.current.map((p) => (p.id === id ? { ...p, status, note } : p))
    proposalsRef.current = next
    setProposals(next)
    if (status === 'skipped') settleAgentOpinion(id, 'skipped')
    else if (status === 'expired') settleAgentOpinion(id, 'expired')
  }, [])

  const skipProposal = useCallback(
    (id: string) => settleProposal(id, 'skipped', 'Skipped by you'),
    [settleProposal],
  )

  /**
   * Books a proposal at the market, unless price has drifted past the retired
   * threshold since the signal fired — then the setup is closed out instead.
   */
  const approveProposal = useCallback(
    async (id: string) => {
      const proposal = proposalsRef.current.find((p) => p.id === id)
      if (!proposal || proposal.status !== 'pending' || approvingProposalIdsRef.current.has(id))
        return
      if (proposal.side !== 'sell') {
        const review = reviewSummary(proposal.reviews)
        if (!review.complete || review.blocked) {
          logEvent({
            kind: 'block',
            subject: proposal.symbol,
            detail: review.blocked
              ? 'Approval blocked: at least one desk agent rejected this proposal.'
              : 'Approval blocked: the five-agent desk review is incomplete.',
          })
          return
        }
      }
      approvingProposalIdsRef.current.add(id)
      try {
        const ins = engine.get(proposal.symbol)
        if (!ins) {
          settleProposal(id, 'expired', 'Instrument unavailable')
          return
        }
        const notional = proposal.qty * ins.price
        let reservation: {
          assetClass: AssetClass
          symbol: string
          notional: number
          opensPosition: boolean
          expiresAt: number
        } | null = null
        if (proposal.side === 'buy') {
          const holdings = Object.entries(portfolioRef.current.holdings).filter(
            ([, holding]) => holding.qty > 0,
          )
          const currentClassExposure = holdings.reduce((sum, [symbol, holding]) => {
            const heldInstrument = engine.get(symbol)
            return heldInstrument?.cls === ins.cls ? sum + holding.qty * heldInstrument.price : sum
          }, 0)
          const currentExposure = holdings.reduce((sum, [symbol, holding]) => {
            const heldInstrument = engine.get(symbol)
            return heldInstrument ? sum + holding.qty * heldInstrument.price : sum
          }, 0)
          const opensPosition = !portfolioRef.current.holdings[ins.symbol]
          const now = Date.now()
          const activeReservations = [...approvalReservationsRef.current.values()].filter(
            (entry) => entry.expiresAt > now,
          )
          if (activeReservations.some((entry) => entry.symbol === ins.symbol)) {
            settleProposal(
              id,
              'expired',
              'A venue buy for this symbol is still awaiting confirmation.',
            )
            return
          }
          const reservedClassExposure = activeReservations
            .filter((entry) => entry.assetClass === ins.cls)
            .reduce((sum, entry) => sum + entry.notional, 0)
          const reservedExposure = activeReservations.reduce(
            (sum, entry) => sum + entry.notional,
            0,
          )
          const reservedPositions = activeReservations.filter((entry) => entry.opensPosition).length
          const reservedTradesToday = activeReservations.length
          const venue = botRef.current.routeToBroker
            ? brokersRef.current.find((broker) => broker.id === activeBrokerRef.current)
            : undefined
          const gate = checkBotEntry({
            instrument: ins,
            proposedNotional: notional,
            currentClassExposure,
            reservedClassExposure,
            currentExposure,
            reservedExposure,
            currentPositions: holdings.length,
            reservedPositions,
            tradesToday: entriesToday(historyRef.current, now),
            reservedTradesToday,
            opensPosition,
            equity: equityOf(portfolioRef.current),
            limits: settingsRef.current.limits,
            riskBlocks: riskBlocksRef.current,
            now,
            requiresVerifiedHistory:
              Boolean(venue && venue.kind !== 'paper') || settingsRef.current.requireRealData,
            requiresRealQuote: settingsRef.current.requireRealData,
            requiresLiveQuote: Boolean(venue && venue.kind !== 'paper'),
          })
          if (gate) {
            logEvent({ kind: gate.kind, subject: ins.symbol, detail: gate.reason })
            settleProposal(id, 'expired', gate.reason)
            return
          }
          reservation = {
            assetClass: ins.cls,
            symbol: ins.symbol,
            notional,
            opensPosition,
            expiresAt: now + BROKER_RESERVATION_TTL_MS,
          }
        }
        const drift = Math.abs(ins.price / proposal.price - 1) * 100
        if (drift > settingsRef.current.maxDriftPct) {
          settleProposal(
            id,
            'expired',
            `Price moved ${drift.toFixed(2)}% since the signal — setup retired`,
          )
          return
        }
        if (reservation) approvalReservationsRef.current.set(id, reservation)
        let keepReservation = false
        try {
          const result = await placeOrder(
            proposal.symbol,
            proposal.side,
            proposal.qty,
            'market',
            0,
            {
              strategy: proposal.strategy ?? botRef.current.strategy,
              indicators: proposal.indicators,
              stopLoss: proposal.stopLoss,
              takeProfit: proposal.takeProfit,
              proposalId: proposal.id,
            },
            'bot',
          )
          keepReservation = Boolean(result.ok && result.accepted && reservation)
          if ((result.ok && result.accepted) || (!result.ok && result.uncertain)) {
            const stopped = { ...botRef.current, running: false }
            botRef.current = stopped
            setBot(stopped)
            setSettings((prev) => {
              const withApproval = { ...prev, requireApproval: true }
              saveSettings(withApproval)
              settingsRef.current = withApproval
              return withApproval
            })
            logEvent({
              kind: 'trade',
              detail: result.ok
                ? 'An approved venue order was accepted without a confirmed fill. Auto scanning was stopped until reconciliation.'
                : 'An approved venue order could not be confirmed as filled. Auto scanning was stopped until reconciliation.',
            })
          }
          settleProposal(
            id,
            result.ok ? (result.accepted ? 'accepted' : 'approved') : 'expired',
            result.ok
              ? result.accepted
                ? (result.message ?? 'Order sent; fill not confirmed. Reconcile at the venue.')
                : `Filled at ${fmtPrice(ins.price, ins.dp)}`
              : result.error,
          )
        } finally {
          if (!keepReservation) approvalReservationsRef.current.delete(id)
        }
      } finally {
        persistPendingBroker()
        approvingProposalIdsRef.current.delete(id)
      }
    },
    [engine, placeOrder, persistPendingBroker, settleProposal, equityOf, logEvent],
  )

  /** Applies generated script steps in order and reports what happened. */
  const runScript = useCallback(
    async (steps: ScriptStep[], prepared?: Proposal): Promise<string[]> => {
      const log: string[] = []
      // A sweep ticket already carries the exact five-agent review shown on
      // screen. Use that review for its order instead of silently reviewing
      // the same setup a second time with different state.
      let pendingPrepared = prepared
      for (const step of steps) {
        switch (step.kind) {
          case 'order': {
            const usePrepared =
              pendingPrepared &&
              step.symbol === pendingPrepared.symbol &&
              step.side === pendingPrepared.side &&
              Math.abs(step.qty - Math.abs(pendingPrepared.qty)) < 1e-9
                ? pendingPrepared
                : null
            if (usePrepared) pendingPrepared = undefined
            const strategy = usePrepared?.strategy ?? botRef.current.strategy
            const risk = riskFor(botRef.current, strategy)
            const ins = engine.get(step.symbol)
            const entry = step.limit ?? ins?.price ?? 0
            const stopLoss =
              step.side === 'buy'
                ? entry * (1 - risk.stopLossPct / 100)
                : entry * (1 + risk.stopLossPct / 100)
            const takeProfit =
              step.side === 'buy'
                ? entry * (1 + risk.takeProfitPct / 100)
                : entry * (1 - risk.takeProfitPct / 100)
            const setup = step.side === 'buy' ? { strategy, stopLoss, takeProfit } : undefined
            const result = await reviewAndPlace(
              step.symbol,
              step.side,
              step.qty,
              step.limit ? 'limit' : 'market',
              step.limit ?? 0,
              setup,
              usePrepared ?? undefined,
            )
            if (!result.ok) {
              log.push(`${step.symbol}: ${result.error}`)
              if (result.blocked) {
                logEvent({ kind: 'block', subject: step.symbol, detail: result.error })
              }
            } else if (step.limit) {
              log.push(
                `Resting ${step.side} of ${step.qty} ${step.symbol} at ${step.limit} — it fills when the market trades through.`,
              )
            } else {
              log.push(
                `${step.side === 'buy' ? 'Bought' : 'Sold'} ${step.qty} ${step.symbol} at market.`,
              )
            }
            break
          }
          case 'close': {
            const result = await closeSymbol(step.symbol)
            log.push(result.ok ? `Closed the ${step.symbol} position.` : result.error)
            break
          }
          case 'select':
            setSelected(step.symbol)
            log.push(`Focused ${step.symbol}.`)
            break
          case 'bot': {
            const next = { ...botRef.current, running: step.running }
            botRef.current = next
            setBot(next)
            log.push(step.running ? 'Bot started.' : 'Bot paused.')
            break
          }
          case 'strategy': {
            const name = STRATEGIES.find((s) => s.id === step.strategy)?.name ?? step.strategy
            const next = { ...botRef.current, strategy: step.strategy }
            botRef.current = next
            setBot(next)
            log.push(`Strategy set to ${name}.`)
            break
          }
          case 'risk': {
            const patch: Partial<RiskSettings> = {}
            if (step.riskPct !== undefined) patch.riskPct = step.riskPct
            if (step.stopLossPct !== undefined) patch.stopLossPct = step.stopLossPct
            if (step.takeProfitPct !== undefined) patch.takeProfitPct = step.takeProfitPct
            const next = patchRisk(botRef.current, patch)
            botRef.current = next
            setBot(next)
            log.push('Risk settings updated.')
            break
          }
          case 'route': {
            if (step.to === 'paper') {
              routeBroker(PAPER_BROKER_ID)
              const next = { ...botRef.current, routeToBroker: false }
              botRef.current = next
              setBot(next)
              log.push('Orders route to the paper ledger.')
            } else {
              const venue = brokersRef.current.find(
                (b) => b.kind !== 'paper' && b.status === 'linked',
              )
              if (!venue) {
                log.push('No linked broker to route to — connect one first.')
              } else {
                routeBroker(venue.id)
                const next = { ...botRef.current, routeToBroker: true }
                botRef.current = next
                setBot(next)
                log.push(`Orders route to ${venue.label}.`)
              }
            }
            break
          }
        }
      }
      return log
    },
    [engine, closeSymbol, routeBroker, reviewAndPlace, logEvent],
  )

  // The API generated scripts call, kept fresh through a ref.
  const apiRef = useRef<KestrelApi | null>(null)
  apiRef.current = {
    order: async (symbol, side, qty) => {
      const result = await reviewAndPlace(symbol, side, qty, 'market', 0)
      if (!result.ok) throw new Error(result.error)
    },
    limit: async (symbol, side, qty, limitPrice) => {
      const result = await reviewAndPlace(symbol, side, qty, 'limit', limitPrice)
      if (!result.ok) throw new Error(result.error)
    },
    close: async (symbol) => {
      const result = await closeSymbol(symbol)
      if (!result.ok) throw new Error(result.error)
    },
    select: (symbol) => setSelected(symbol),
    bot: (patch) => {
      const next = { ...botRef.current, ...patch }
      botRef.current = next
      setBot(next)
    },
    strategy: (id) => {
      const next = { ...botRef.current, strategy: id }
      botRef.current = next
      setBot(next)
    },
    risk: (patch) => {
      const next = patchRisk(botRef.current, patch)
      botRef.current = next
      setBot(next)
    },
    route: (target) => {
      if (target === 'paper') {
        routeBroker(PAPER_BROKER_ID)
        setBot((prev) => ({ ...prev, routeToBroker: false }))
        return
      }
      const venue = brokersRef.current.find((b) => b.kind !== 'paper' && b.status === 'linked')
      if (!venue) return
      routeBroker(venue.id)
      setBot((prev) => ({ ...prev, routeToBroker: true }))
    },
  }

  useEffect(() => {
    const current = apiRef
    const api: KestrelApi = {
      order: (symbol, side, qty) => current.current!.order(symbol, side, qty),
      limit: (symbol, side, qty, limitPrice) =>
        current.current!.limit(symbol, side, qty, limitPrice),
      close: (symbol) => current.current!.close(symbol),
      select: (symbol) => current.current!.select(symbol),
      bot: (patch) => current.current!.bot(patch),
      strategy: (id) => current.current!.strategy(id),
      risk: (patch) => current.current!.risk(patch),
      route: (target) => current.current!.route(target),
    }
    window.kestrel = api
    return () => {
      delete window.kestrel
    }
  }, [])

  const cancelOrder = (id: string) => {
    const order = ordersRef.current.find((entry) => entry.id === id)
    if (order?.proposalId) settleAgentOpinion(order.proposalId, 'expired')
    const next = ordersRef.current.map((entry) =>
      entry.id === id
        ? { ...entry, status: 'cancelled' as const, note: 'Cancelled by you' }
        : entry,
    )
    ordersRef.current = next
    setOrders(next)
  }

  const cancelAllOrders = () => {
    const working = ordersRef.current.filter((entry) => entry.status === 'working')
    if (working.length === 0) return
    if (
      !window.confirm(`Cancel ${working.length} working order${working.length === 1 ? '' : 's'}?`)
    ) {
      return
    }
    for (const order of working) {
      if (order.proposalId) settleAgentOpinion(order.proposalId, 'expired')
    }
    const ids = new Set(working.map((order) => order.id))
    const next = ordersRef.current.map((entry) =>
      ids.has(entry.id)
        ? { ...entry, status: 'cancelled' as const, note: 'Cancelled by you' }
        : entry,
    )
    ordersRef.current = next
    setOrders(next)
    logEvent({
      kind: 'order',
      detail: `Cancelled ${working.length} working order${working.length === 1 ? '' : 's'}.`,
    })
  }

  const saveBroker = (conn: BrokerConnection) => {
    const exists = brokersRef.current.some((b) => b.id === conn.id)
    const next = exists
      ? brokersRef.current.map((b) => (b.id === conn.id ? conn : b))
      : [...brokersRef.current, conn]
    brokersRef.current = next
    setBrokers(next)
    if (!exists && conn.status === 'linked' && conn.kind !== 'paper') routeBroker(conn.id)
  }

  const removeBroker = (id: string) => {
    const next = brokersRef.current.filter((b) => b.id !== id)
    brokersRef.current = next
    setBrokers(next)
    const keptRoutes = Object.fromEntries(
      Object.entries(routesRef.current).filter(([, brokerId]) => brokerId !== id),
    ) as Partial<Record<AssetClass, string>>
    routesRef.current = keptRoutes
    setRoutes(keptRoutes)
    if (activeBrokerRef.current === id) routeBroker(PAPER_BROKER_ID)
  }

  const closePosition = () => {
    void closeSymbol(instrument.symbol)
  }

  const adjustAccount = (amount: number): string | null => {
    const result = adjustCash(portfolioRef.current, amount)
    if (!result.ok) return result.error
    portfolioRef.current = result.portfolio
    setPortfolio(result.portfolio)
    setFlows((prev) => [...prev, newCashFlow(amount)].slice(-500))
    // A deposit is not trading P&L: move the day anchor with it so "today"
    // and the daily loss limit measure the same capital base.
    const nextGovernor = {
      ...governorRef.current,
      startEquity: governorRef.current.startEquity + amount,
    }
    governorRef.current = nextGovernor
    dayAnchorRef.current = {
      ...dayAnchorRef.current,
      startEquity: dayAnchorRef.current.startEquity + amount,
    }
    setGovernor(nextGovernor)
    logEvent({
      kind: 'order',
      detail:
        amount > 0
          ? `Deposited ${money(amount)} into the paper account.`
          : `Withdrew ${money(-amount)} from the paper account.`,
    })
    return null
  }

  const resetDayAnchor = () => {
    if (
      !window.confirm(
        "Reset today's loss anchor to current equity? This restores the daily loss budget.",
      )
    ) {
      return
    }
    const anchor = newDayAnchor(equity, Date.now())
    governorRef.current = anchor
    dayAnchorRef.current = anchor
    setGovernor(anchor)
    logEvent({
      kind: 'session',
      detail: `Reset the day anchor at ${money(equity)}; the daily loss budget is restored.`,
    })
  }

  const createAlert = (symbol: string, direction: AlertDirection, price: number, note?: string) => {
    setAlerts((prev) => [newAlert(symbol, direction, price, note), ...prev].slice(0, 50))
  }

  const updateAlert = (
    id: string,
    patch: { direction: AlertDirection; price: number; note?: string },
  ) => {
    setAlerts((prev) =>
      prev.map((alert) => {
        if (alert.id !== id) return alert
        const next: PriceAlert = { ...alert, ...patch }
        if (!patch.note) delete next.note
        // A changed level is a new watch: drop the fired/snoozed state.
        if (patch.price !== alert.price || patch.direction !== alert.direction) {
          delete next.triggeredAt
          delete next.snoozedUntil
        }
        return next
      }),
    )
  }

  const snoozeAlertUntil = (id: string, until: number) => {
    setAlerts((prev) => prev.map((alert) => (alert.id === id ? snoozeAlert(alert, until) : alert)))
  }

  const resumeAlert = (id: string) => {
    setAlerts((prev) =>
      prev.map((alert) => {
        if (alert.id !== id) return alert
        const next = { ...alert }
        delete next.snoozedUntil
        return next
      }),
    )
  }

  const rearmAlertById = (id: string) => {
    setAlerts((prev) => prev.map((alert) => (alert.id === id ? rearmAlert(alert) : alert)))
  }

  const removeAlert = (id: string) => {
    setAlerts((prev) => prev.filter((alert) => alert.id !== id))
  }

  const clearTriggeredAlerts = () => {
    setAlerts((prev) => prev.filter((alert) => !alert.triggeredAt))
  }

  const resetAccount = () => {
    if (
      routingRef.current ||
      pendingBrokerExitsRef.current.size > 0 ||
      approvalReservationsRef.current.size > 0
    ) {
      window.alert('Reconcile pending broker orders before resetting the account.')
      return
    }
    if (!window.confirm('Reset the account to $100,000, clear fills and cancel working orders?'))
      return
    const fresh = startingPortfolio()
    portfolioRef.current = fresh
    cooldownsRef.current = {}
    setPortfolio(fresh)
    setFills([])
    historyRef.current = []
    setTradeHistory([])
    setOrders([])
    ordersRef.current = []
    exitsRef.current = {}
    setExits({})
    setEquitySeries([])
    setFlows([])
    setBotActivity([])
    noVenueExitWarningRef.current.clear()
    brokerExitRetryAtRef.current.clear()
    setProposals([])
    proposalsRef.current = []
    approvalReservationsRef.current.clear()
    pendingBrokerExitsRef.current.clear()
    persistPendingBroker()
    approvingProposalIdsRef.current.clear()
    const freshAnchor = newDayAnchor(START_CASH, Date.now())
    governorRef.current = freshAnchor
    dayAnchorRef.current = freshAnchor
    setGovernor(freshAnchor)
    auditRef.current = []
    setAuditLog([])
    const stopped = { ...botRef.current, running: false }
    botRef.current = stopped
    setBot(stopped)
    logEvent({ kind: 'order', detail: 'Reset the paper account to $100,000.' })
  }

  const updateBot = (patch: Partial<BotConfig>) => {
    const next = { ...botRef.current, ...patch }
    botRef.current = next
    setBot(next)
  }

  const reloadForAccount = () => {
    if (import.meta.env.MODE !== 'test') window.location.reload()
  }

  const signIn = (next: Profile) => {
    saveProfile(next)
    setProfile(next)
    reloadForAccount()
  }

  const updateProfile = (next: Profile) => {
    const name = next.name.trim()
    const email = next.email.trim().toLowerCase()
    if (!name) throw new Error('Enter a name for this profile.')
    if (next.provider === 'password' && !email) {
      throw new Error('A local password profile needs its sign-in email.')
    }
    if (email && !validEmail(email)) throw new Error('Enter a valid email address.')
    const safe =
      next.provider === 'password' && next.email
        ? updateLocalAccountName(next.email, name)
        : { ...next, name, email }
    saveProfile(safe)
    setProfile(safe)
  }

  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (!profile || profile.provider !== 'password') {
      throw new Error('Only a local password account can change its password here.')
    }
    await changeLocalPassword(profile.email, currentPassword, newPassword)
  }

  const signOut = () => {
    clearProfile()
    const stopped = { ...botRef.current, running: false }
    botRef.current = stopped
    setBot(stopped)
    setProfile(null)
    setBillingNotice('')
    setView('trade')
    reloadForAccount()
  }

  const commitSubscription = (next: BillingState) => {
    saveSubscription(next)
    setSubscription(next)
  }

  const activateMockBilling = (plan: PaidPlanId, cycle: BillingCycle) => {
    const next = activateMockPlan(plan, cycle, subscription.provider)
    commitSubscription(next)
    setBillingNotice(
      `${PLANS.find((entry) => entry.id === plan)?.name ?? plan} test plan active. No card was charged.`,
    )
  }

  const cancelBillingPlan = () => {
    if (!subscription || subscription.plan === 'scout') return
    if (subscription.provider !== 'mock') {
      setBillingNotice('Manage or cancel a live plan in the provider portal.')
      return
    }
    commitSubscription(cancelSubscriptionState(subscription.provider))
    setBillingNotice('Test plan canceled. The desk is back on Scout.')
  }

  const settleCheckout = async (
    plan: PaidPlanId,
    cycle: BillingCycle,
    completion: CheckoutCompletion,
  ) => {
    let claimError = ''
    if (completion.reference) {
      const reference = completion.reference.trim()
      const email = profile?.email.trim().toLowerCase() ?? ''
      if (reference && email && subscription.provider !== 'mock') {
        savePendingBillingClaim({ provider: subscription.provider, reference, email })
      }
      setBillingNotice('Confirming payment with the billing backend...')
      try {
        const claimed = await claimBilling(subscription.provider, reference, email)
        if (claimed) {
          clearPendingBillingClaim()
          commitSubscription(claimed)
          const name = PLANS.find((entry) => entry.id === claimed.plan)?.name ?? claimed.plan
          setBillingNotice(`${name} plan active. Payment verified.`)
          return
        }
      } catch (error) {
        claimError = error instanceof Error ? error.message : 'Payment verification failed.'
      }
    }
    if (completion.sandbox) {
      activateMockBilling(plan, cycle)
      setBillingNotice('Test payment completed. The test plan is now active.')
      return
    }
    if (claimError) {
      setBillingNotice(`${claimError} If payment succeeded, contact support with your receipt.`)
      return
    }
    setBillingNotice(
      'Payment received. Access will activate after the provider webhook confirms it.',
    )
  }

  const startCheckout = async (plan: PaidPlanId, cycle: BillingCycle) => {
    if (!profile) throw new Error('Sign in before starting checkout.')
    if (!profile.email.trim()) {
      throw new Error('Add an email to your profile before starting checkout.')
    }
    setBillingNotice('')
    if (subscription.provider === 'paddle') {
      await openPaddleCheckout(plan, cycle, profile.email, (completion) => {
        void settleCheckout(plan, cycle, completion)
      })
      const message = 'Paddle checkout opened. Complete the payment in the overlay.'
      setBillingNotice(message)
      return message
    }
    if (subscription.provider === 'paystack') {
      await openPaystackCheckout(plan, cycle, profile.email, (completion) => {
        void settleCheckout(plan, cycle, completion)
      })
      const message = 'Paystack checkout opened. Complete the payment in the Paystack window.'
      setBillingNotice(message)
      return message
    }
    return 'Test mode: use the local checkout below.'
  }

  // A provider redirect returns here without a client callback. Never trust the
  // query as proof of payment: verify a reference with the backend, otherwise
  // wait for the signed webhook to update the entitlement. A reference that
  // failed to verify is kept and retried on the next load.
  useEffect(() => {
    if (!profile) return
    const returned = readBillingReturn()
    const pending = loadPendingBillingClaim()
    if (returned) clearBillingReturn()
    if (returned && !returned.reference) {
      setBillingNotice(
        'Payment received. Access will activate when the signed provider webhook confirms it.',
      )
      return
    }
    const email = profile.email.trim().toLowerCase()
    const retrying = !returned
    const reference = returned?.reference || pending?.reference || ''
    if (!reference) return
    if (subscription.provider === 'mock' || !email) {
      setBillingNotice(
        'Payment received. Access will activate when the signed provider webhook confirms it.',
      )
      return
    }
    if (
      !returned &&
      pending &&
      (pending.provider !== subscription.provider || pending.email !== email)
    ) {
      return
    }
    savePendingBillingClaim({ provider: subscription.provider, reference, email })
    let cancelled = false
    setBillingNotice(
      retrying
        ? 'Retrying payment verification with the billing backend...'
        : 'Confirming payment with the billing backend...',
    )
    void claimBilling(subscription.provider, reference, email)
      .then((claimed) => {
        if (cancelled) return
        if (!claimed) {
          setBillingNotice(
            'Payment received. Access will activate when the signed provider webhook confirms it.',
          )
          return
        }
        clearPendingBillingClaim()
        commitSubscription(claimed)
        const name = PLANS.find((entry) => entry.id === claimed.plan)?.name ?? claimed.plan
        setBillingNotice(`${name} plan active. Payment verified.`)
      })
      .catch((error) => {
        if (cancelled) return
        setBillingNotice(
          `${error instanceof Error ? error.message : 'Payment verification failed.'} The reference is saved and will retry on the next load. If payment succeeded, contact support with your receipt.`,
        )
      })
    return () => {
      cancelled = true
    }
  }, [profile, subscription.provider])

  const changeSettings = (patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch }
      saveSettings(next)
      settingsRef.current = next
      return next
    })
  }

  /** Auto execution runs the bot and books every signal without asking. */
  /** Starts a backtested model on the paper ledger from the Test lab. */
  const executeBacktestedStrategy = (
    config: BotConfig,
    mode: 'auto' | 'approval',
    label: string,
  ) => {
    const next = { ...config, running: true, routeToBroker: false }
    botRef.current = next
    setBot(next)
    changeSettings({ requireApproval: mode === 'approval' })
    logEvent({
      kind: 'session',
      subject: config.strategy,
      detail: `Executing ${label} on the paper ledger in ${mode === 'auto' ? 'auto' : 'approval'} mode.`,
    })
  }

  const autoOn = bot.running && !settings.requireApproval
  const toggleAutoExecute = () => {
    if (autoOn) {
      const next = { ...botRef.current, running: false }
      botRef.current = next
      setBot(next)
      changeSettings({ requireApproval: true })
      return
    }
    changeSettings({ requireApproval: false })
    const next = { ...botRef.current, running: true }
    botRef.current = next
    setBot(next)
  }

  // Hold the screen awake while the bot is armed. Wake Lock is the closest a
  // web build gets to a foreground service: without it Android is free to
  // suspend the WebView, and replaying missed scans is all that is left.
  useEffect(() => {
    if (!autoOn) return
    let handle: { release: () => Promise<void> } | null = null
    let cancelled = false
    void requestWakeLock().then((acquired) => {
      if (cancelled) {
        void acquired?.release()
        return
      }
      handle = acquired
      if (!acquired) {
        logEvent({
          kind: 'feed',
          detail:
            'This browser will not hold the screen awake — background scans are replayed on return',
        })
      }
    })
    return () => {
      cancelled = true
      void handle?.release()
    }
  }, [autoOn, logEvent])

  /** Puts a whole saved terminal in place, refs included, so the next tick sees it. */
  const applyState = (next: StoredState): boolean => {
    if (
      routingRef.current ||
      pendingBrokerExitsRef.current.size > 0 ||
      approvalReservationsRef.current.size > 0
    ) {
      logEvent({
        kind: 'order',
        detail: 'Reconcile pending broker orders before restoring a snapshot.',
      })
      return false
    }
    deskSnapshotRef.current = next
    portfolioRef.current = next.portfolio
    setPortfolio(next.portfolio)
    setFills(next.fills)
    historyRef.current = next.history
    setTradeHistory(next.history)
    botRef.current = next.bot
    setBot(next.bot)
    ordersRef.current = next.orders
    setOrders(next.orders)
    setEquitySeries(next.equity)
    brokersRef.current = next.brokers
    setBrokers(next.brokers)
    activeBrokerRef.current = next.activeBroker
    setActiveBroker(next.activeBroker)
    routesRef.current = next.routes
    setRoutes(next.routes)
    exitsRef.current = next.exits
    setExits(next.exits)
    auditRef.current = next.audit
    setAuditLog(next.audit)
    governorRef.current = next.governor
    setGovernor(next.governor)
    setFlows(next.flows)
    setBotActivity([])
    setProposals([])
    proposalsRef.current = []
    cooldownsRef.current = {}
    approvalReservationsRef.current.clear()
    pendingBrokerExitsRef.current.clear()
    persistPendingBroker()
    approvingProposalIdsRef.current.clear()
    return true
  }

  const exportState = () => {
    const saved = withoutSecrets({
      portfolio,
      fills: fills.slice(0, 80),
      history: tradeHistory.slice(0, 1200),
      bot,
      orders: orders.slice(0, 40),
      equity: equitySeries.slice(-240),
      brokers,
      activeBroker,
      routes,
      exits,
      audit: auditLog.slice(0, 120),
      governor,
      flows,
    })
    const blob = new Blob(
      [
        JSON.stringify(
          {
            app: 'kestrel',
            version: SCHEMA_VERSION,
            savedAt: new Date().toISOString(),
            state: {
              version: SCHEMA_VERSION,
              ...saved,
              settings,
              alerts: alerts.slice(0, 200),
              favorites: favorites.slice(0, 200),
              stocks: loadExtraStocks(),
              chart: {
                symbol: selected,
                range,
                mode: chartMode,
                studies: chartStudies,
                drawTools: chartDrawTools,
              },
            },
          },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    )
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `kestrel-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
  }

  const importState = async (file: File) => {
    if (file.size > MAX_BACKUP_SIZE) {
      window.alert('That backup is too large to import (maximum 5 MB).')
      return
    }
    let next: StoredState | null
    let extras: BackupExtras | null = null
    try {
      const parsed = JSON.parse(await file.text()) as { state?: unknown }
      const candidate =
        parsed && typeof parsed === 'object' && 'state' in parsed ? parsed.state : parsed
      next = parseState(JSON.stringify(candidate))
      if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
        const raw = candidate as Record<string, unknown>
        extras = {
          ...(raw.settings && typeof raw.settings === 'object'
            ? { settings: parseSettings(raw.settings) }
            : {}),
          ...(Array.isArray(raw.alerts) ? { alerts: parseAlerts(raw.alerts) } : {}),
          ...(Array.isArray(raw.favorites) ? { favorites: parseFavorites(raw.favorites) } : {}),
          ...(Array.isArray(raw.stocks) ? { stocks: parseExtraStocks(raw.stocks) } : {}),
          ...(raw.chart && typeof raw.chart === 'object'
            ? { chart: parseChartPrefs(raw.chart) }
            : {}),
        }
      }
    } catch {
      next = null
    }
    if (!next) {
      window.alert('That file is not a RAHADESK backup.')
      return
    }
    if (!window.confirm('Replace the current paper account with this backup?')) return
    if (
      routingRef.current ||
      pendingBrokerExitsRef.current.size > 0 ||
      approvalReservationsRef.current.size > 0
    ) {
      window.alert('Reconcile pending broker orders before restoring a backup.')
      return
    }
    if (!applyState(next)) return
    if (extras?.settings) {
      saveSettings(extras.settings)
      settingsRef.current = extras.settings
      setSettings(extras.settings)
    }
    if (extras?.alerts) {
      saveAlerts(extras.alerts)
      alertsRef.current = extras.alerts
      setAlerts(extras.alerts)
    }
    if (extras?.favorites) {
      saveFavorites(extras.favorites)
      setFavorites(extras.favorites)
    }
    if (extras?.stocks) {
      for (const stock of extras.stocks) engine.addStock(stock.symbol, stock.name)
      saveExtraStocks(extras.stocks)
      setNow(Date.now())
    }
    if (extras?.chart) {
      saveChartPrefs(extras.chart)
      setSelected(extras.chart.symbol)
      setRange(extras.chart.range)
      setChartMode(extras.chart.mode)
      setChartStudies(extras.chart.studies)
      setChartDrawTools(Boolean(extras.chart.drawTools))
    }
  }

  const change = changePct(instrument)
  const changeTone = change === null ? '' : change >= 0 ? 'up' : 'down'
  const sessionStart = equitySeries[0]?.t ?? now
  const rangePoints = CHART_RANGES.find((r) => r.id === range)?.points ?? 288
  const held = portfolio.holdings[instrument.symbol]
  const attached = held ? exits[instrument.symbol] : undefined
  const exitLevels: PlanLevel[] = attached
    ? [
        { label: attached.trailPct ? 'Trail' : 'Stop', price: attached.stopLoss, tone: 'stop' },
        { label: 'Target', price: attached.takeProfit, tone: 'target' },
      ]
    : []
  const entryLevels: PlanLevel[] =
    held && held.qty > 1e-8
      ? [{ label: `Entry ${units(held.qty)}`, price: held.avgCost, tone: 'entry' }]
      : []
  const chartLevels: PlanLevel[] = [
    ...(planLevels?.symbol === instrument.symbol ? planLevels.levels : []),
    ...entryLevels,
    ...exitLevels,
  ].filter(
    (level, index, all) =>
      all.findIndex(
        (candidate) =>
          candidate.tone === level.tone && Math.abs(candidate.price - level.price) < 1e-9,
      ) === index,
  )
  const chartTrade: ChartTrade | undefined =
    held && held.qty > 1e-8
      ? {
          side: 'long',
          qty: held.qty,
          entry: held.avgCost,
          mark: instrument.price,
          pnl: (instrument.price - held.avgCost) * held.qty,
          pnlPct: held.avgCost > 0 ? ((instrument.price - held.avgCost) / held.avgCost) * 100 : 0,
          stopLoss: attached?.stopLoss,
          takeProfit: attached?.takeProfit,
        }
      : undefined
  const chartBars =
    historicalBars?.symbol === instrument.symbol && historicalBars.range === range
      ? historicalBars.bars
      : undefined
  const rangeMs = CHART_RANGES.find((item) => item.id === range)?.ms ?? 0
  const chartWindowBars = chartBars
    ? chartBars.filter((bar) => bar.time >= (chartBars[chartBars.length - 1]?.time ?? 0) - rangeMs)
    : undefined
  const chartData = chartWindowBars
    ? chartWindowBars.map((bar) => bar.close)
    : instrument.history.slice(-rangePoints)
  const chartHistoryVerified = Boolean(chartBars?.length) || Boolean(instrument.historyVerified)
  const chartHistoryLabel = historicalBars?.source
    ? historicalBars.source
    : instrument.historyVerified
      ? 'Verified bar history'
      : 'Simulated chart history'
  const chartAnchored = Boolean(historicalBars?.source) && !instrument.live
  const ticketRecommendation = useMemo(() => {
    const marketMatch = matchStrategyToMarket(instrument, bot)
    const strategy = bot.strategyMode === 'market-fit' ? marketMatch.strategy : bot.strategy
    const strategyName = strategy
      ? (STRATEGIES.find((item) => item.id === strategy)?.name ?? strategy)
      : null
    return {
      ...marketMatch,
      strategy,
      reason:
        bot.strategyMode === 'market-fit'
          ? marketMatch.reason
          : `${strategyName ?? bot.strategy} is armed. Manual entries use this model's exits; market fit says ${
              marketMatch.strategy
                ? (STRATEGIES.find((item) => item.id === marketMatch.strategy)?.name ??
                  marketMatch.strategy)
                : 'no setup'
            }.`,
      verifiedHistory: Boolean(instrument.historyVerified),
      indicators: strategy
        ? [
            ...indicatorReadings(
              strategy,
              instrument.history,
              {
                ...defaultParams(strategy),
                ...(bot.params[strategy] ?? {}),
              },
              pipSize(instrument.price, instrument.cls),
            ),
            { label: 'Market regime', value: marketMatch.regime },
            {
              label: 'History source',
              value: instrument.historyVerified ? 'Verified bars' : 'Simulated',
            },
          ]
        : [],
    }
  }, [instrument, bot])
  const high = chartWindowBars?.length
    ? Math.max(...chartWindowBars.map((bar) => bar.high))
    : Math.max(...chartData)
  const low = chartWindowBars?.length
    ? Math.min(...chartWindowBars.map((bar) => bar.low))
    : Math.min(...chartData)
  const rangeChange = ((chartData[chartData.length - 1] - chartData[0]) / chartData[0]) * 100
  const lastChartBar =
    chartWindowBars?.[chartWindowBars.length - 1] ?? chartBars?.[chartBars.length - 1]

  const botSells = fills.filter((f) => f.source === 'bot' && f.side === 'sell')
  const botStats = {
    trades: fills.filter((f) => f.source === 'bot').length,
    winRate: botSells.length
      ? (botSells.filter((f) => (f.pnl ?? 0) > 0).length / botSells.length) * 100
      : null,
    realized: botSells.reduce((sum, f) => sum + (f.pnl ?? 0), 0),
  }

  const clock = new Date(now).toLocaleTimeString('en-GB', { hour12: false })
  const linkedBrokers = brokers.filter((b) => b.kind !== 'paper' && b.status === 'linked').length
  const pendingCount = proposals.filter((p) => p.status === 'pending').length
  const visibleViews = VIEWS.filter((item) => !item.adminOnly || isAdmin)
  const activeView = VIEWS.find((v) => v.id === view) ?? {
    id: view,
    label: 'Settings',
    short: 'Settings',
    hint: 'Profile & approvals',
  }
  const badgeFor = (id: ViewId) =>
    id === 'trades'
      ? positionRows.length
      : id === 'brokers'
        ? linkedBrokers
        : id === 'settings'
          ? pendingCount
          : 0
  const desktopPrimaryViews = DESKTOP_PRIMARY_IDS.flatMap((id) => {
    const item = visibleViews.find((entry) => entry.id === id)
    return item ? [item] : []
  })
  const desktopGroups = DESKTOP_NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.ids.flatMap((id) => {
      const item = visibleViews.find((entry) => entry.id === id)
      return item ? [item] : []
    }),
  })).filter((group) => group.items.length > 0)
  const desktopMoreActive = !DESKTOP_PRIMARY_IDS.includes(view)
  const desktopMoreBadge = desktopGroups.reduce(
    (total, group) => total + group.items.reduce((sum, item) => sum + badgeFor(item.id), 0),
    0,
  )
  const mobilePrimaryViews = MOBILE_PRIMARY_IDS.flatMap((id) => {
    const item = visibleViews.find((entry) => entry.id === id)
    return item ? [item] : []
  })
  const mobileMoreViews = visibleViews.filter((item) => !MOBILE_PRIMARY_IDS.includes(item.id))
  const mobileMoreActive = !MOBILE_PRIMARY_IDS.includes(view)
  const mobileMoreBadge = mobileMoreViews.reduce((total, item) => total + badgeFor(item.id), 0)

  const openSymbol = useCallback((symbol: string) => {
    setSelected(symbol)
    setView('trade')
  }, [])

  const paletteCommands: Command[] = [
    ...visibleViews.map((item) => ({
      id: `view-${item.id}`,
      label: item.label,
      hint: item.hint,
      group: 'Go to',
      run: () => setView(item.id),
    })),
    {
      id: 'toggle-auto',
      label: autoOn ? 'Stop auto execution' : 'Start auto execution',
      hint: autoOn ? 'Return to approving every proposal' : 'Book every signal without asking',
      group: 'Actions',
      run: toggleAutoExecute,
    },
    {
      id: 'reset-day',
      label: 'Reset day anchor',
      hint: 'Start a fresh daily risk budget',
      group: 'Actions',
      run: resetDayAnchor,
    },
    {
      id: 'export-backup',
      label: 'Export desk backup',
      hint: 'Download the current paper desk as JSON',
      group: 'Actions',
      run: exportState,
    },
    ...(positionRows.length > 0
      ? [
          {
            id: 'close-all-positions',
            label: 'Close all positions',
            hint: `Flatten ${positionRows.length} open position${positionRows.length === 1 ? '' : 's'} at market`,
            group: 'Actions',
            run: closeAllPositions,
          },
        ]
      : []),
    ...(orders.some((order) => order.status === 'working')
      ? [
          {
            id: 'cancel-all-orders',
            label: 'Cancel all working orders',
            hint: 'Remove every resting limit order',
            group: 'Actions',
            run: cancelAllOrders,
          },
        ]
      : []),
  ]

  const hasTradingActivity =
    positionRows.length > 0 ||
    tradeHistory.length > 0 ||
    orders.some((order) => order.status === 'working') ||
    proposals.length > 0
  const hasDeskEvents = auditLog.length > 0
  const riskPanel = (
    <RiskPanel
      rows={riskRows}
      equity={equity}
      quotes={quotePrices}
      limits={settings.limits}
      startEquity={dayAnchor.startEquity}
      tradesToday={tradesToday}
      losingStreak={losingStreak}
      onResetDay={resetDayAnchor}
    />
  )
  const accountPanel = (
    <AccountPanel
      portfolio={portfolio}
      equity={equity}
      unrealized={unrealized}
      realized={netRealized}
      maintenanceMargin={maintenance}
      marginExcess={marginExcess}
      flows={flows}
      onOpenSettings={() => setView('settings')}
      onAdjust={adjustAccount}
    />
  )
  const deskLogPanel = <DeskLog events={auditLog} dayChangePct={dayChangePct} />

  if (!profile) return <LoginScreen onSubmit={signIn} />

  return (
    <div className="app">
      <a className="skip-link" href="#main">
        Skip to market view
      </a>
      <Topbar
        autoOn={autoOn}
        onToggleAuto={toggleAutoExecute}
        botRunning={bot.running}
        clock={clock}
        feedBadge={feedBadge}
        feedTitle={feedTitle}
        sessionBadge={sessionBadge}
        sessionTitle={sessionTitle}
        sessionOpen={sessionOpen}
        feedWarn={feedFailed > 0 || streamStatus.state === 'error'}
        feedLive={feedLive}
        equity={equity}
        dayChangePct={dayChangePct}
        pendingCount={pendingCount}
        settingsActive={view === 'settings'}
        onOpenSettings={() => setView('settings')}
        onOpenPalette={() => setPaletteOpen(true)}
        name={profile.name}
      />
      {storageWarning && (
        <div className="error" role="alert">
          <span>
            {storageConflict
              ? 'Another tab changed this desk. Reload its newer state, or explicitly keep this tab and overwrite it.'
              : 'This desk could not be saved. Export a backup and check browser storage before continuing.'}
          </span>
          {storageConflict && (
            <span className="error__actions">
              <button className="mini-btn" type="button" onClick={() => window.location.reload()}>
                Reload latest
              </button>
              <button
                className="mini-btn mini-btn--quiet"
                type="button"
                onClick={() => {
                  acknowledgeStorageConflict()
                  setStorageConflict(false)
                  setStorageWarning(!saveDesk(deskSnapshotRef.current))
                }}
              >
                Keep this tab
              </button>
            </span>
          )}
        </div>
      )}

      {!compactNav && (
        <nav className="nexus-nav" aria-label="Terminal sections">
          {desktopPrimaryViews.map((item) => {
            const badge = badgeFor(item.id)
            return (
              <button
                key={item.id}
                className={view === item.id ? 'is-active' : ''}
                aria-label={item.label}
                aria-current={view === item.id ? 'page' : undefined}
                title={item.hint}
                onClick={() => setView(item.id)}
              >
                {item.short}
                {badge > 0 && <span className="nexus-nav__badge">{badge}</span>}
              </button>
            )
          })}
          <div className="nexus-nav__more">
            <button
              className={`nexus-nav__more-btn${desktopMoreActive ? ' is-active' : ''}`}
              aria-label="More sections"
              aria-expanded={navMoreOpen}
              aria-haspopup="menu"
              title="Research, venues and setup"
              onClick={() => setNavMoreOpen((open) => !open)}
            >
              {desktopMoreActive ? activeView.short : 'More'}
              {desktopMoreBadge > 0 && <span className="nexus-nav__badge">{desktopMoreBadge}</span>}
            </button>
            {navMoreOpen && (
              <div className="nexus-nav__menu">
                {desktopGroups.map((group) => (
                  <div className="nexus-nav__group" key={group.label}>
                    <span className="nexus-nav__group-label">{group.label}</span>
                    {group.items.map((item) => {
                      const badge = badgeFor(item.id)
                      return (
                        <button
                          key={item.id}
                          className={view === item.id ? 'is-active' : ''}
                          aria-label={item.label}
                          aria-current={view === item.id ? 'page' : undefined}
                          title={item.hint}
                          onClick={() => {
                            setView(item.id)
                            setNavMoreOpen(false)
                          }}
                        >
                          {item.label}
                          {badge > 0 && <span className="nexus-nav__badge">{badge}</span>}
                        </button>
                      )
                    })}
                  </div>
                ))}
              </div>
            )}
          </div>
        </nav>
      )}

      <div className="app__body">
        <div className="app__main">
          <div className="terminal">
            <main className="col col--mid" id="main" ref={mainRef} tabIndex={-1}>
              {riskBlocks.length > 0 && (
                <div className="riskbar" role="status">
                  <strong>Entries paused</strong>
                  <span>{riskBlocks[0].reason}</span>
                  {riskBlocks.length > 1 && (
                    <span className="riskbar__more">
                      +{riskBlocks.length - 1} more limit breached
                    </span>
                  )}
                  <span className="riskbar__note">Stops, targets and exits still run.</span>
                </div>
              )}
              {view === 'overview' && (
                <OverviewPanel
                  equity={equity}
                  startingCash={START_CASH}
                  dayChangePct={dayChangePct}
                  fills={tradeHistory}
                  points={equitySeries}
                  startTs={sessionStart}
                  deposited={portfolio.deposited}
                  flows={flows}
                  now={now}
                  onNavigate={setView}
                  onSelectSymbol={setSelected}
                />
              )}

              {view === 'markets' && (
                <div className="view view--markets">
                  <Watchlist
                    instruments={engine.instruments}
                    selected={instrument.symbol}
                    filter={filter}
                    onFilter={setFilter}
                    onSelect={(symbol) => {
                      setSelected(symbol)
                      setView('trade')
                    }}
                    onAddStock={addStockSymbol}
                    catalog={catalogStatus}
                    favorites={favorites}
                    onToggleFavorite={toggleWatchFavorite}
                  />
                </div>
              )}
              {view === 'trade' && (
                <div className="view view--trade">
                  {selectedPending && (
                    <div className="catalog-pending" role="status">
                      Loading {selected} from the venue directory. The desk will switch when it
                      arrives.
                    </div>
                  )}
                  <div className="market">
                    <div className="market__head">
                      <div>
                        <div className="market__id">
                          <span
                            className="dot"
                            style={{ background: CLASS_COLOR[instrument.cls] }}
                          />
                          <span>{instrument.cls}</span>
                          <span className="market__name">{instrument.name}</span>
                          <span
                            className={instrument.live ? 'market__feed is-live' : 'market__feed'}
                            title={
                              instrument.live
                                ? `${instrument.source} ${
                                    instrument.quoteKind === 'snapshot' ? 'snapshot' : 'quote'
                                  } · updated ${clockTime(
                                    quoteTimestamp(instrument) ?? now,
                                  )} (${quoteAgeLabel(
                                    quoteTimestamp(instrument),
                                    now,
                                  )}); chart history is ${chartHistoryVerified ? 'verified' : 'simulated'}`
                                : chartAnchored
                                  ? `Simulated tape anchored to ${historicalBars?.source}; no free live quote feed for this market`
                                  : 'No free key-less feed for this market — the tape is simulated'
                            }
                          >
                            {instrument.live
                              ? `${instrument.quoteKind === 'snapshot' ? 'Snapshot' : 'Live'} · ${quoteAgeLabel(quoteTimestamp(instrument), now)}`
                              : chartAnchored
                                ? 'Simulated tape'
                                : 'Simulated'}
                          </span>
                          <span
                            className={`market__history${chartHistoryVerified ? ' is-verified' : ''}`}
                          >
                            {chartHistoryLabel}
                          </span>
                        </div>
                        <h1>{instrument.symbol}</h1>
                      </div>
                      <div className="market__quote">
                        <span className={`market__price ${changeTone}`} key={instrument.price}>
                          {fmtPrice(instrument.price, instrument.dp)}
                        </span>
                        <span className={`market__chg ${changeTone}`}>
                          {change === null ? '—' : `${signedPct(change)} today`}
                        </span>
                      </div>
                    </div>

                    <div
                      className="market__ohlc"
                      aria-label="Latest candle open, high, low and close"
                    >
                      <span>
                        O <b>{fmtPrice(lastChartBar?.open ?? instrument.price, instrument.dp)}</b>
                      </span>
                      <span>
                        H{' '}
                        <b className="up">{fmtPrice(lastChartBar?.high ?? high, instrument.dp)}</b>
                      </span>
                      <span>
                        L{' '}
                        <b className="down">{fmtPrice(lastChartBar?.low ?? low, instrument.dp)}</b>
                      </span>
                      <span>
                        C{' '}
                        <b className={changeTone}>
                          {fmtPrice(lastChartBar?.close ?? instrument.price, instrument.dp)}
                        </b>
                      </span>
                      <span className="market__ohlc-time">
                        {historicalBars?.timeframe ?? range}
                      </span>
                    </div>

                    <div className="chartcontrols">
                      <div className="chartcontrols__left">
                        <InstrumentPicker
                          instruments={engine.instruments}
                          selected={instrument.symbol}
                          favorites={favorites}
                          onSelect={setSelected}
                        />
                        <div className="ranges" role="group" aria-label="Chart range">
                          {CHART_RANGES.map((r) => (
                            <button
                              key={r.id}
                              className={range === r.id ? 'range is-active' : 'range'}
                              aria-pressed={range === r.id}
                              onClick={() => setRange(r.id)}
                            >
                              {r.id}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="chartcontrols__right">
                        <div className="chartmode" role="group" aria-label="Chart style">
                          <button
                            className={chartMode === 'line' ? 'is-active' : ''}
                            aria-pressed={chartMode === 'line'}
                            onClick={() => setChartMode('line')}
                          >
                            Line
                          </button>
                          <button
                            className={chartMode === 'candles' ? 'is-active' : ''}
                            aria-pressed={chartMode === 'candles'}
                            onClick={() => setChartMode('candles')}
                          >
                            Candles
                          </button>
                        </div>
                        <details className="chartmenu">
                          <summary>
                            Indicators
                            <span>
                              {STUDY_DEFS.filter((study) => chartStudies[study.id]).length}
                            </span>
                          </summary>
                          <div className="chartmenu__panel">
                            {STUDY_DEFS.map((study) => (
                              <label key={study.id}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(chartStudies[study.id])}
                                  onChange={() =>
                                    setChartStudies((prev) => ({
                                      ...prev,
                                      [study.id]: !prev[study.id],
                                    }))
                                  }
                                />
                                <span>{study.label}</span>
                              </label>
                            ))}
                          </div>
                        </details>
                      </div>
                    </div>

                    <VelaPriceChart
                      data={chartData}
                      bars={chartBars}
                      source={historicalBars?.source}
                      timeframe={historicalBars?.timeframe}
                      color={CLASS_COLOR[instrument.cls]}
                      label={range}
                      symbol={instrument.symbol}
                      mode={chartMode}
                      dp={instrument.dp}
                      studies={chartStudies}
                      levels={chartLevels.length > 0 ? chartLevels : undefined}
                      trade={chartTrade}
                      onPickPrice={(price) => setChartPick({ price, at: Date.now() })}
                      onCreateAlert={(price, direction) =>
                        createAlert(instrument.symbol, direction, price, 'Chart level')
                      }
                      showDrawingTools={chartDrawTools}
                      onShowDrawingToolsChange={setChartDrawTools}
                    />

                    <dl className="market__stats">
                      <div>
                        <dt>Prev close</dt>
                        <dd>
                          {instrument.prevCloseKnown === false
                            ? '—'
                            : fmtPrice(instrument.prevClose, instrument.dp)}
                        </dd>
                      </div>
                      <div>
                        <dt>{range} high</dt>
                        <dd>{fmtPrice(high, instrument.dp)}</dd>
                      </div>
                      <div>
                        <dt>{range} low</dt>
                        <dd>{fmtPrice(low, instrument.dp)}</dd>
                      </div>
                      <div>
                        <dt>{range} change</dt>
                        <dd className={rangeChange >= 0 ? 'up' : 'down'}>
                          {signedPct(rangeChange)}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="midgrid">
                    <TradeTicket
                      key={instrument.symbol}
                      instrument={instrument}
                      cash={portfolio.cash}
                      holding={portfolio.holdings[instrument.symbol]}
                      short={shortsOf(portfolio)[instrument.symbol]}
                      options={optionsOf(portfolio)}
                      connections={brokers}
                      activeBrokerId={activeBrokerConn.id}
                      maxQuoteAgeSec={settings.limits.maxQuoteAgeSec}
                      remembered={routes[instrument.cls] === activeBrokerConn.id}
                      requireRealData={settings.requireRealData}
                      recommendation={ticketRecommendation}
                      pickedPrice={chartPick}
                      onRoute={routeBroker}
                      onOpenTrades={() => setView('trades')}
                      onSubmit={submitOrder}
                      onPropose={(side, type, limit) =>
                        proposeTicketExits(
                          instrument.symbol,
                          side,
                          type,
                          limit,
                          ticketRecommendation.strategy,
                        )
                      }
                    />
                    <PositionCard
                      instrument={instrument}
                      holding={portfolio.holdings[instrument.symbol]}
                      short={shortsOf(portfolio)[instrument.symbol]}
                      exit={exits[instrument.symbol]}
                      shortExit={exits[`short:${instrument.symbol}`]}
                      options={optionRows
                        .filter((row) => row.holding.underlying === instrument.symbol)
                        .map((row) => ({
                          key: row.key,
                          label: optionContractLabel(row.holding),
                          side: row.holding.side,
                          qty: row.holding.qty,
                          avgPremium: row.holding.avgPremium,
                          mark: row.mark,
                          exit: exits[`option:${optionKey(row.holding)}`],
                        }))}
                      onClose={closePosition}
                      onCloseShort={() => void closeShort(instrument.symbol)}
                      onCloseOption={(key) => void closeOption(key)}
                      onExerciseOption={(key) => {
                        void exerciseOption(key).then((result) => {
                          if (!result.ok) window.alert(result.error)
                        })
                      }}
                    />
                  </div>

                  <AlertsPanel
                    instruments={engine.instruments}
                    selected={instrument.symbol}
                    alerts={alerts}
                    onCreate={createAlert}
                    onUpdate={updateAlert}
                    onSnooze={snoozeAlertUntil}
                    onResume={resumeAlert}
                    onRearm={rearmAlertById}
                    onRemove={removeAlert}
                    onClearTriggered={clearTriggeredAlerts}
                  />
                </div>
              )}

              {view === 'scan' && (
                <ScanPanel
                  instruments={engine.instruments}
                  bot={bot}
                  requireVerified={settings.requireRealData}
                  onOpen={(symbol) => {
                    setSelected(symbol)
                    setView('trade')
                  }}
                />
              )}

              {view === 'strategies' && (
                <StrategiesTab
                  bot={bot}
                  instruments={engine.instruments}
                  instrument={instrument}
                  exits={exits}
                  portfolio={portfolio}
                  tick={now}
                  onChange={updateBot}
                />
              )}

              {view === 'settings' && (
                <SettingsView
                  profile={displayProfile!}
                  settings={settings}
                  onChangeSettings={changeSettings}
                  onSaveProfile={updateProfile}
                  onChangePassword={changePassword}
                  onSignOut={signOut}
                  onExport={exportState}
                  onImport={(file) => void importState(file)}
                  onReset={resetAccount}
                  equity={equity}
                  startingCash={START_CASH}
                  feedHealth={feedHealth}
                  onRefreshFeed={() => {
                    setFeedNonce((n) => n + 1)
                    setCatalogRefresh((n) => n + 1)
                  }}
                  billing={subscription}
                  billingNotice={billingNotice}
                  onCheckout={startCheckout}
                  onActivateMock={activateMockBilling}
                  onCancelBilling={cancelBillingPlan}
                  syncPanel={
                    <DeskSyncPanel
                      state={deskSnapshot}
                      onApply={applyState}
                      onNotice={(message) => logEvent({ kind: 'feed', detail: message })}
                    />
                  }
                />
              )}

              {view === 'admin' && isAdmin && <AdminPanel profile={displayProfile!} />}

              {view === 'trades' && (
                <div className="view">
                  <div className="view__head">
                    <div>
                      <h1 className="view__title">Current trades</h1>
                      <p className="view__sub">
                        {positionRows.length
                          ? `${positionRows.length} open position${positionRows.length === 1 ? '' : 's'}`
                          : 'No open positions'}
                        {' · '}
                        {tradeHistory.length} fill{tradeHistory.length === 1 ? '' : 's'} logged
                      </p>
                    </div>
                    <span className="view__meta">{money(equity)}</span>
                  </div>

                  {!hasTradingActivity && (
                    <section className="panel trades-empty">
                      <div>
                        <span className="kicker">Paper desk ready</span>
                        <h2>No trades yet</h2>
                        <p>
                          Open the desk chart to place your first paper order, or browse markets to
                          pick a symbol. Risk limits and the paper balance stay visible below.
                        </p>
                      </div>
                      <div className="trades-empty__actions">
                        <button className="mini-btn" type="button" onClick={() => setView('trade')}>
                          Open desk chart
                        </button>
                        <button
                          className="mini-btn"
                          type="button"
                          onClick={() => setView('markets')}
                        >
                          Browse markets
                        </button>
                        <button
                          className="mini-btn mini-btn--quiet"
                          type="button"
                          onClick={() => setView('bot')}
                        >
                          Open test lab
                        </button>
                      </div>
                    </section>
                  )}

                  <div className="trades-grid">
                    <div className="stack">
                      {hasTradingActivity && (
                        <>
                          {holdingRows.length > 0 && (
                            <TradeCharts rows={holdingRows} onSelect={openSymbol} />
                          )}
                          <section className="panel">
                            <header className="panel__head">
                              <h2>Trade performance</h2>
                              <span className="panel__meta">
                                session from {clockTime(sessionStart)} · {equitySeries.length}{' '}
                                samples
                              </span>
                            </header>
                            <PerformanceChart
                              points={equitySeries}
                              fills={tradeHistory}
                              startTs={sessionStart}
                              deposited={portfolio.deposited}
                              flows={flows}
                              symbol={instrument.symbol}
                            />
                          </section>
                          <AnalyticsPanel fills={tradeHistory} points={equitySeries} />
                          {deskLogPanel}
                        </>
                      )}
                      {riskPanel}
                      {!hasTradingActivity && hasDeskEvents && deskLogPanel}
                      {hasTradingActivity && accountPanel}
                      {hasTradingActivity && (
                        <>
                          <Positions
                            rows={positionRows}
                            onSelect={openSymbol}
                            onClose={closePositionRow}
                            onCloseAll={closeAllPositions}
                          />
                          <TradeLog
                            fills={tradeHistory}
                            priceOf={(symbol) => engine.get(symbol)?.price}
                            optionMarkOf={markOptionContract}
                            onSelect={openSymbol}
                          />
                        </>
                      )}
                    </div>
                    <div className="stack">
                      {hasTradingActivity ? (
                        <>
                          <Proposals
                            proposals={proposals}
                            onApprove={(id) => void approveProposal(id)}
                            onSkip={skipProposal}
                          />
                          <WorkingOrders
                            orders={orders}
                            onCancel={cancelOrder}
                            onSelect={openSymbol}
                            onCancelAll={cancelAllOrders}
                          />
                          <Activity fills={fills} onSelect={openSymbol} />
                        </>
                      ) : (
                        accountPanel
                      )}
                    </div>
                  </div>
                </div>
              )}

              {view === 'bot' && (
                <div className="view">
                  <div className="view__head">
                    <div>
                      <h1 className="view__title">Test lab</h1>
                      <p className="view__sub">
                        One strategy per run, tuned per symbol class, sized by risk.
                      </p>
                    </div>
                    <span className="view__meta">
                      {botStats.trades} bot trade{botStats.trades === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="trades-grid">
                    <BotPanel
                      bot={bot}
                      onChange={updateBot}
                      stats={botStats}
                      instruments={engine.instruments.length}
                      brokerLabel={
                        activeBrokerConn.kind === 'paper' ? null : activeBrokerConn.label
                      }
                      history={historyHydration}
                    />
                    <BacktestPanel
                      instrument={instrument}
                      bot={bot}
                      onExecute={executeBacktestedStrategy}
                      history={
                        instrument.historyVerified
                          ? instrument.history
                          : historicalBars?.bars.map((bar) => bar.close)
                      }
                      historySource={
                        instrument.historyVerified
                          ? instrument.historySource
                          : historicalBars?.source
                      }
                    />
                  </div>
                </div>
              )}

              {view === 'brokers' && (
                <div className="view">
                  <div className="view__head">
                    <div>
                      <h1 className="view__title">Broker connections</h1>
                      <p className="view__sub">
                        Hold keys locally and route orders to the venue you pick.
                      </p>
                    </div>
                    <span className="view__meta">
                      {linkedBrokers} linked ·{' '}
                      {activeBrokerConn.kind === 'paper' ? 'paper' : activeBrokerConn.label}
                    </span>
                  </div>

                  <Brokers
                    connections={brokers}
                    activeId={activeBroker}
                    onSave={saveBroker}
                    onRemove={removeBroker}
                    onRoute={routeBroker}
                  />
                  <Reconciliation
                    fills={tradeHistory}
                    pending={pendingBroker}
                    onClearExit={clearPendingBrokerExit}
                    onClearReservation={clearPendingBrokerReservation}
                    onClearAll={clearAllPendingBroker}
                  />
                </div>
              )}

              {view === 'agents' && (
                <div className="view">
                  <div className="view__head">
                    <div>
                      <h1 className="view__title">Agent desk</h1>
                      <p className="view__sub">
                        Five independent mandates review every proposal before execution.
                      </p>
                    </div>
                    <span className="view__meta">{pendingCount} pending</span>
                  </div>
                  <AgentsPanel
                    proposals={proposals}
                    context={agentContext}
                    onPrepareSetup={prepareAutoDesk}
                    onExecuteSetup={executeDeskSetups}
                    unattendedBlock={
                      riskBlocks.find((block) => block.code === 'graduation')?.reason ?? null
                    }
                    botActivity={botActivity}
                    onOpenSettings={() => setView('settings')}
                  />
                </div>
              )}

              {view === 'scripts' && (
                <div className="view">
                  <div className="view__head">
                    <div>
                      <h1 className="view__title">Scripts</h1>
                      <p className="view__sub">
                        Read a chart into a trade plan, or describe an action in plain English.
                      </p>
                    </div>
                    <span className="view__meta">Paper account</span>
                  </div>

                  <ScriptsPanel
                    instruments={engine.instruments}
                    selected={instrument.symbol}
                    onSelect={setSelected}
                    equity={equity}
                    cash={portfolio.cash}
                    holdingQty={portfolio.holdings[instrument.symbol]?.qty ?? 0}
                    portfolio={portfolio}
                    onRun={runScript}
                    onOpenTrades={() => setView('trades')}
                    onShowLevels={(plan: ChartPlan) => {
                      setPlanLevels({ symbol: plan.read.symbol, levels: plan.levels })
                      setSelected(plan.read.symbol)
                      setView('trade')
                    }}
                    onLevelsChange={(plan: ChartPlan) =>
                      setPlanLevels({ symbol: plan.read.symbol, levels: plan.levels })
                    }
                    mandates={settings.mandates}
                    sentiment={sentimentBySymbol[instrument.symbol] ?? null}
                  />
                  <PynecorePanel
                    instrument={instrument}
                    bars={
                      historicalBars?.symbol === instrument.symbol ? historicalBars.bars : undefined
                    }
                    timeframe={historicalBars?.timeframe}
                  />
                </div>
              )}
            </main>
          </div>

          {compactNav && (
            <>
              <nav className="dock" aria-label="Terminal sections">
                {mobilePrimaryViews.map((item) => {
                  const badge = badgeFor(item.id)
                  return (
                    <button
                      key={item.id}
                      className={view === item.id ? 'dock__btn is-active' : 'dock__btn'}
                      aria-label={item.label}
                      aria-current={view === item.id ? 'page' : undefined}
                      onClick={() => setView(item.id)}
                    >
                      <span className="dock__icon" aria-hidden="true">
                        <svg
                          viewBox="0 0 24 24"
                          width="16"
                          height="16"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          {DOCK_ICONS[item.id]}
                        </svg>
                      </span>
                      <span className="dock__label dock__label--full">{item.label}</span>
                      <span className="dock__label dock__label--short" aria-hidden="true">
                        {item.short}
                      </span>
                      <span className="dock__hint">{item.hint}</span>
                      {badge > 0 && <span className="dock__badge">{badge}</span>}
                    </button>
                  )
                })}
                <button
                  type="button"
                  className={`dock__btn dock__btn--more${mobileMoreActive ? ' is-active' : ''}`}
                  aria-label="More"
                  aria-haspopup="dialog"
                  aria-expanded={dockMoreOpen}
                  aria-controls="dock-more"
                  onClick={() => setDockMoreOpen(true)}
                >
                  <span className="dock__icon" aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      width="16"
                      height="16"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      {MORE_ICON}
                    </svg>
                  </span>
                  <span className="dock__label dock__label--full">More</span>
                  <span className="dock__label dock__label--short" aria-hidden="true">
                    More
                  </span>
                  <span className="dock__hint">All sections</span>
                  {mobileMoreBadge > 0 && <span className="dock__badge">{mobileMoreBadge}</span>}
                  {bot.running && <span className="dock__live" aria-hidden="true" />}
                </button>
                <span className="dock__view">
                  {activeView.label} · {activeView.hint}
                </span>
              </nav>

              {dockMoreOpen && (
                <div
                  className="dock-more"
                  role="presentation"
                  onClick={(event) => {
                    if (event.target === event.currentTarget) setDockMoreOpen(false)
                  }}
                >
                  <div
                    className="dock-more__panel"
                    id="dock-more"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="dock-more-title"
                  >
                    <header className="dock-more__head">
                      <div>
                        <span className="kicker">Terminal</span>
                        <h2 id="dock-more-title">All sections</h2>
                      </div>
                      <button
                        type="button"
                        className="dock-more__close"
                        aria-label="Close sections"
                        onClick={() => setDockMoreOpen(false)}
                        autoFocus
                      >
                        ×
                      </button>
                    </header>
                    <button
                      type="button"
                      className="dock-more__search"
                      onClick={() => {
                        setDockMoreOpen(false)
                        setPaletteOpen(true)
                      }}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        width="16"
                        height="16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.7"
                        strokeLinecap="round"
                        aria-hidden="true"
                      >
                        <circle cx="10.5" cy="10.5" r="6.2" />
                        <path d="m15.2 15.2 4.1 4.1" />
                      </svg>
                      <span>Search or jump</span>
                    </button>
                    <div className="dock-more__grid">
                      {mobileMoreViews.map((item) => {
                        const badge = badgeFor(item.id)
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={view === item.id ? 'is-active' : ''}
                            aria-current={view === item.id ? 'page' : undefined}
                            onClick={() => {
                              setView(item.id)
                              setDockMoreOpen(false)
                            }}
                          >
                            <span className="dock-more__icon" aria-hidden="true">
                              <svg
                                viewBox="0 0 24 24"
                                width="18"
                                height="18"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                {DOCK_ICONS[item.id]}
                              </svg>
                            </span>
                            <span className="dock-more__copy">
                              <strong>{item.label}</strong>
                              <small>{item.hint}</small>
                            </span>
                            {badge > 0 && <span className="dock-more__badge">{badge}</span>}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <CommandPalette
        open={paletteOpen}
        commands={paletteCommands}
        onClose={() => setPaletteOpen(false)}
      />
    </div>
  )
}
