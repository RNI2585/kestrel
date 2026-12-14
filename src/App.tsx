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
  sizeForStopRisk,
  runBotStep,
  type BotConfig,
  type BotIntent,
  type RiskSettings,
  type StrategyId,
} from './bot'
import {
  START_CASH,
  adjustCash,
  applyOrder,
  limitReached,
  newCashFlow,
  startingPortfolio,
  type CashFlow,
  type Fill,
  type Holding,
  type IndicatorReading,
  type OrderType,
  type Portfolio,
  type Side,
  type WorkingOrder,
} from './trade'
import {
  PAPER_BROKER_ID,
  paperConnection,
  submitBrokerOrder,
  venueSymbol,
  type BrokerConnection,
} from './brokers'
import { clockTime, money, price as fmtPrice, signedPct, units } from './format'
import { exitHit, exitsFrom, trailExit, type ExitBook } from './exits'
import {
  evaluateAlerts,
  loadAlerts,
  newAlert,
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
import { restoreVerifiedHistory, saveVerifiedHistory } from './verifiedHistoryStore'
import type { FeedHealth } from './feedHealth'
import {
  activateMockPlan,
  cancelSubscription as cancelSubscriptionState,
  loadSubscription,
  openPaddleCheckout,
  openPaystackCheckout,
  saveSubscription,
  type BillingCycle,
  type BillingState,
  type CheckoutCompletion,
  type PaidPlanId,
} from './billing'
import { claimBilling } from './billingClaim'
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
import { closedNote, marketState, quoteStale } from './session'
import { noteOnce, type AuditEvent, type AuditKind } from './audit'
import type { EquityPoint } from './timeline'
import {
  clearProfile,
  loadProfile,
  loadSettings,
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
  rankStrategyCandidates,
  reviewBlockReason,
  proposeExitLevels,
  reviewSummary,
  type AgentQuestionContext,
  type ProposalReview,
} from './agents'
import {
  CHART_RANGES,
  DEFAULT_CHART_PREFS,
  STUDY_DEFS,
  loadChartPrefs,
  saveChartPrefs,
  type ChartMode,
  type ChartRangeId,
  type ChartStudies,
} from './chartPrefs'
import Watchlist from './components/Watchlist'
import InstrumentPicker from './components/InstrumentPicker'
import VelaPriceChart from './components/VelaPriceChart'
import TradeTicket from './components/TradeTicket'
import PositionCard from './components/PositionCard'
import TradeCharts from './components/TradeCharts'
import AccountPanel from './components/AccountPanel'
import AlertsPanel from './components/AlertsPanel'
import TradeLog from './components/TradeLog'
import Positions from './components/Positions'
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
import LoginScreen from './components/LoginScreen'
import Topbar from './components/Topbar'
import {
  loadExtraStocks,
  loadFavorites,
  saveExtraStocks,
  saveFavorites,
  toggleFavorite,
} from './watchlistStore'
import CommandPalette, { type Command } from './components/CommandPalette'
import AnalyticsPanel from './components/AnalyticsPanel'
import RiskPanel from './components/RiskPanel'
import Reconciliation from './components/Reconciliation'
import {
  DESK_STORAGE_KEY,
  MAX_BACKUP_SIZE,
  SCHEMA_VERSION,
  loadState,
  parseState,
  saveDesk,
  withoutSecrets,
  type StoredState,
} from './storage'
import { catchUp, humanSpan, requestWakeLock, TICK_MS } from './scheduler'
import { startBridgeStream, startCoinbaseStream, type StreamStatus } from './quoteStream'

const MAX_SPARKLINE_STOCKS = 40

/** Best-effort desktop notification; the desk log is the source of truth. */
function notifyPriceAlert(alert: PriceAlert): void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    new Notification(`Kestrel · ${alert.symbol}`, {
      body: `Price crossed ${alert.direction === 'above' ? 'above' : 'below'} ${alert.price}.`,
    })
  } catch {
    // notifications are a convenience, never a requirement
  }
}

type ViewId =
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

const VIEWS: { id: ViewId; label: string; short: string; hint: string }[] = [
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
]

/** Nexus-style grouped navigation. The mobile dock keeps the flat shortcut row. */
const RAIL_GROUPS: { label: string; ids: ViewId[] }[] = [
  { label: 'Trading', ids: ['trade', 'markets', 'scan', 'trades'] },
  { label: 'Desk', ids: ['agents', 'bot'] },
  { label: 'Tools', ids: ['strategies', 'scripts', 'brokers'] },
  { label: 'Account', ids: ['settings'] },
]

/** One compact stroke icon per tab, drawn to match the rest of the chrome. */
const DOCK_ICONS: Record<ViewId, ReactNode> = {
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
}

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

  useEffect(() => {
    const query = window.matchMedia?.('(max-width: 960px)')
    if (!query) return
    const sync = () => setCompactNav(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])

  const [initial] = useState(loadState)
  const [storageWarning, setStorageWarning] = useState(false)
  const [portfolio, setPortfolio] = useState<Portfolio>(initial.portfolio)
  const portfolioRef = useRef(portfolio)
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
  const pendingBrokerExitsRef = useRef(new Set<string>())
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
  const [view, setView] = useState<ViewId>('trade')
  const [paletteOpen, setPaletteOpen] = useState(false)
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
          range === '1M' &&
          instrument &&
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
              : ins.catalogRank === undefined
                ? 2
                : 3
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

  const [profile, setProfile] = useState<Profile | null>(loadProfile)
  const [subscription, setSubscription] = useState<BillingState>(loadSubscription)
  const [billingNotice, setBillingNotice] = useState('')
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const settingsRef = useRef(settings)
  const [proposals, setProposals] = useState<Proposal[]>([])
  const proposalsRef = useRef(proposals)
  const [alerts, setAlerts] = useState<PriceAlert[]>(loadAlerts)
  const alertsRef = useRef(alerts)
  const approvingProposalIdsRef = useRef(new Set<string>())
  const approvalReservationsRef = useRef(
    new Map<string, { assetClass: AssetClass; notional: number; opensPosition: boolean }>(),
  )

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === DESK_STORAGE_KEY || event.key === null) setStorageWarning(true)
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

  // Live quotes: crypto from Coinbase, spot metals from gold-api and the daily
  // FX fix from open.er-api, all key-less and open to the browser. Stocks and
  // energy have no such feed, so they keep the simulated tape.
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
  // pushes crypto as it trades, and an SSE bridge you run yourself can cover
  // stocks and energy, which have no key-less feed the browser may call.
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
  /** Quotes that arrived between two flushes, applied in one batch. */
  const pendingQuotesRef = useRef<Record<string, QuoteUpdate>>({})

  useEffect(() => {
    const push = (quotes: Record<string, QuoteUpdate>) => {
      Object.assign(pendingQuotesRef.current, quotes)
    }
    const listed = coinbaseSymbols()
    const streamSymbols = [
      ...new Set(
        listed.length > 0
          ? listed
          : engine.instruments
              .filter(
                (instrument) => instrument.cls === 'Crypto' && instrument.source === 'Coinbase',
              )
              .map((instrument) => instrument.providerSymbol ?? providerSymbol(instrument.symbol)),
      ),
    ].slice(0, 80)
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
    return () => {
      stopSocket()
      stopBridge()
    }
  }, [settings.streamUrl, feedNonce, engine.instruments])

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

  useEffect(() => {
    alertsRef.current = alerts
    saveAlerts(alerts)
  }, [alerts])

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
      const equity =
        portfolioRef.current.cash +
        Object.entries(portfolioRef.current.holdings).reduce(
          (sum, [symbol, held]) => sum + held.qty * (engine.get(symbol)?.price ?? 0),
          0,
        )
      const riskBudget = (equity * risk.riskPct) / 100
      const stopDistance = Math.abs(intent.price - exits.stopLoss)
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
        indicators: intent.indicators,
        stopLoss: exits.stopLoss,
        takeProfit: exits.takeProfit,
        rr: exits.rr,
      }
      proposal.reviews = buildProposalReviews(proposal, {
        instruments: engine.instruments,
        portfolio: portfolioRef.current,
        equity,
        risk,
      })
      return proposal
    },
    [engine],
  )

  /**
   * Parks the bot's signals in the approvals inbox. One pending proposal per
   * market and direction at a time, so a repeated scan cannot stack duplicates.
   */
  const enqueueProposals = useCallback(
    (intents: BotIntent[]) => {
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
        return [...fresh, ...prev].slice(0, 20)
      })
    },
    [proposalForIntent],
  )

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [view])

  const equityOf = useCallback(
    (pf: Portfolio) =>
      pf.cash +
      Object.entries(pf.holdings).reduce(
        (sum, [symbol, held]) => sum + held.qty * (engine.get(symbol)?.price ?? 0),
        0,
      ),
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
    ): Proposal | null => {
      if (side !== 'buy') return null
      const ins = engine.get(symbol)
      if (!ins) return null
      const strategy = setup?.strategy ?? botRef.current.strategy
      const risk = riskFor(botRef.current, strategy)
      const entry = type === 'limit' && limit > 0 ? limit : ins.price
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
          : proposeExitLevels({
              side,
              entry,
              instrument: ins,
              risk,
              strategyName: STRATEGIES.find((item) => item.id === strategy)?.name,
            })
      const proposal: Proposal = {
        id: `manual-${Date.now()}-${symbol}`,
        ts: Date.now(),
        symbol,
        side,
        qty,
        price: entry,
        reason: `Manual ${type} entry on ${strategy}`,
        status: 'pending',
        strategy,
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
      })
      return proposal
    },
    [engine, equityOf],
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
   * Builds a full setup for the auto desk: every strategy that covers the
   * market is scored, the best current long signal becomes the proposal, and
   * the five agents review its exits before the operator can launch it.
   */
  const prepareAutoSetup = useCallback(
    (rawSymbol: string) => {
      const symbol = rawSymbol.trim().toUpperCase()
      const ins = engine.get(symbol)
      if (!ins) {
        return { ok: false as const, error: `${symbol || 'That symbol'} is not on the desk.` }
      }
      if ((portfolioRef.current.holdings[symbol]?.qty ?? 0) > 1e-8) {
        return {
          ok: false as const,
          error: `Already holding ${symbol}. Close that position before launching a new setup.`,
        }
      }
      const candidates = rankStrategyCandidates(ins, botRef.current)
      const best = candidates.find((candidate) => candidate.dir === 1)
      if (!best) {
        return {
          ok: false as const,
          error: `No long setup across the strategies that trade ${ins.cls}.`,
          candidates,
        }
      }
      const risk = riskFor(botRef.current, best.strategy)
      const exits = proposeExitLevels({
        side: 'buy',
        entry: ins.price,
        instrument: ins,
        risk,
        strategyName: best.name,
      })
      const equity = equityOf(portfolioRef.current)
      const notional = sizeForStopRisk(
        equity,
        risk.riskPct,
        exits.stopLossPct,
        equity * (botRef.current.maxAllocPct / 100),
        portfolioRef.current.cash,
        marketCondition(ins.history).volatilityPct,
      )
      const qty = ins.price > 0 ? notional / ins.price : 0
      if (!Number.isFinite(qty) || qty <= 0) {
        return {
          ok: false as const,
          error: `The risk budget cannot size a ${symbol} entry right now.`,
          candidates,
        }
      }
      const tuning = {
        ...defaultParams(best.strategy),
        ...(botRef.current.params[best.strategy] ?? {}),
      }
      const intent: BotIntent = {
        symbol,
        side: 'buy',
        qty,
        price: ins.price,
        reason: `Auto desk picked ${best.name} (${best.backtestPct >= 0 ? '+' : ''}${best.backtestPct.toFixed(2)}% backtest): ${best.signal}`,
        strategy: best.strategy,
        indicators: indicatorReadings(
          best.strategy,
          ins.history,
          tuning,
          pipSize(ins.price, ins.cls),
          ins.historyBars,
        ),
        stopLoss: exits.stopLoss,
        takeProfit: exits.takeProfit,
      }
      return { ok: true as const, proposal: proposalForIntent(intent, 0), candidates }
    },
    [engine, equityOf, proposalForIntent],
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
        const held = pf.holdings[fill.symbol]
        if (!held) {
          if (next[fill.symbol]) {
            delete next[fill.symbol]
            changed = true
          }
          continue
        }
        const ins = engine.get(fill.symbol)
        if (fill.side !== 'buy' || !ins) continue
        if (next[fill.symbol]) continue
        const risk = riskFor(botRef.current, fill.strategy ?? botRef.current.strategy)
        next[fill.symbol] =
          fill.stopLoss && fill.takeProfit
            ? { stopLoss: fill.stopLoss, takeProfit: fill.takeProfit }
            : exitsFrom(held.avgCost, risk, ins.dp)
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

  /** Drops any auto-execution intent that the five-agent desk rejects. */
  const reviewedIntents = useCallback(
    (intents: BotIntent[]): BotIntent[] =>
      intents.flatMap((intent) => {
        const proposal = proposalForIntent(intent, 0)
        const summary = reviewSummary(proposal.reviews)
        if (deskIsGreen(proposal.reviews)) {
          return [
            {
              ...intent,
              qty: proposal.qty,
              stopLoss: proposal.stopLoss,
              takeProfit: proposal.takeProfit,
            },
          ]
        }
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
      }),
    [proposalForIntent, logEvent],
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
      try {
        for (const intent of intents) {
          if (!venueSymbol(conn.kind, intent.symbol)) continue
          const routed = await submitBrokerOrder(conn, {
            symbol: intent.symbol,
            side: intent.side,
            qty: intent.qty,
            price: intent.price,
          })
          lastMessage = routed.message
          if (!routed.ok) {
            failed = true
            logEvent({ kind: 'order', subject: intent.symbol, detail: routed.message })
            continue
          }
          if (routed.status === 'accepted') {
            logEvent({ kind: 'order', subject: intent.symbol, detail: routed.message })
            continue
          }
          if (!routed.filledQty || !routed.averagePrice) {
            failed = true
            logEvent({
              kind: 'order',
              subject: intent.symbol,
              detail:
                'The venue response lacked confirmed fill details; check the venue before retrying.',
            })
            continue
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
            continue
          }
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
          })
        }
        if (booked.length > 0) {
          portfolioRef.current = pf
          setPortfolio(pf)
          setFills((prev) => [...withMatches(booked), ...prev].slice(0, 160))
          syncExits(pf, booked)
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
        routingRef.current = false
      }
    },
    [logEvent, syncExits, withMatches],
  )

  const dispatchAttachedExit = useCallback(
    async (symbol: string, ins: Instrument, qty: number, reason: string) => {
      if (routingRef.current || pendingBrokerExitsRef.current.has(symbol)) return
      const brokerId = routesRef.current[ins.cls] ?? activeBrokerRef.current
      const conn = brokersRef.current.find((broker) => broker.id === brokerId)
      if (!conn || conn.kind === 'paper' || !venueSymbol(conn.kind, symbol)) {
        logEvent({
          kind: 'order',
          subject: symbol,
          detail: 'Stop/target was hit, but no linked venue supports closing this instrument.',
        })
        return
      }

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
          keepPending = routed.status !== 'rejected'
          logEvent({ kind: 'order', subject: symbol, detail: routed.message })
          return
        }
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
        }
        portfolioRef.current = result.portfolio
        setPortfolio(result.portfolio)
        setFills((prev) => [...withMatches([fill]), ...prev].slice(0, 160))
        syncExits(result.portfolio, [fill])
        if (routed.status === 'partial') {
          logEvent({
            kind: 'order',
            subject: symbol,
            detail: `${routed.message} The remaining position stays open with its exit attached.`,
          })
        }
      } catch (error) {
        keepPending = true
        logEvent({
          kind: 'order',
          subject: symbol,
          detail: `Could not confirm the broker exit: ${error instanceof Error ? error.message : String(error)}. Check the venue before retrying.`,
        })
      } finally {
        if (!keepPending) pendingBrokerExitsRef.current.delete(symbol)
        routingRef.current = false
      }
    },
    [logEvent, syncExits, withMatches],
  )

  /**
   * One scan of the desk: advance the tape, roll the day, run the bot, fill
   * resting limits and evaluate stops and targets. It used to live inside the
   * interval; lifting it out is what lets a wake-up after a background pause
   * replay the scans it missed.
   */
  const step = useCallback(() => {
    engine.tick()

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
      const approvalReservations = [...approvalReservationsRef.current.values()]
      const approvalReservedClass = approvalReservations
        .filter((entry) => entry.assetClass === ins.cls)
        .reduce((sum, entry) => sum + entry.notional, 0)
      const approvalReservedExposure = approvalReservations.reduce(
        (sum, entry) => sum + entry.notional,
        0,
      )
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
        tradesToday: entriesToday(tradeHistory, scannedAt),
        reservedTradesToday: reservedTradesToday + approvalReservations.length,
        opensPosition,
        equity: equityOf(portfolioRef.current),
        limits: settingsRef.current.limits,
        riskBlocks: blocks,
        now: scannedAt,
        requiresVerifiedHistory: Boolean(venue && venue.kind !== 'paper'),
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
            })
          }
          if (booked.length > 0) {
            portfolioRef.current = pf
            setPortfolio(pf)
            setFills((prev) => [...withMatches(booked), ...prev].slice(0, 160))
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
        if (!ins) return { ...order, status: 'cancelled', note: 'Instrument unavailable' }
        if (!limitReached(order, ins.price)) return order
        const result = applyOrder(pf, order.symbol, ins.price, order.side, order.qty)
        if (!result.ok) return { ...order, status: 'cancelled', note: result.error }
        pf = result.portfolio
        fillsNow.push({
          id: `limit-${order.id}`,
          ts: Date.now(),
          symbol: order.symbol,
          side: order.side,
          qty: order.qty,
          price: ins.price,
          source: 'manual',
          reason: `Limit order filled at ${fmtPrice(ins.price, ins.dp)}`,
          pnl: result.pnl,
          stopLoss: order.stopLoss,
          takeProfit: order.takeProfit,
        })
        return { ...order, status: 'filled', note: `Filled at ${fmtPrice(ins.price, ins.dp)}` }
      })
      ordersRef.current = next
      setOrders(next)
      if (fillsNow.length > 0) {
        portfolioRef.current = pf
        setPortfolio(pf)
        setFills((prev) => [...withMatches(fillsNow), ...prev].slice(0, 160))
        syncExits(pf, fillsNow)
      }
    }

    // attached stops and targets: whatever opened the trade — the bot, a
    // chart plan, a script or the ticket — it closes when either level hits
    const book = exitsRef.current
    if (!routingRef.current && Object.keys(book).length > 0) {
      let pf = portfolioRef.current
      const exitFills: Fill[] = []
      let nextBook: ExitBook | null = null
      for (const [symbol, armed] of Object.entries(book)) {
        const held = pf.holdings[symbol]
        const ins = engine.get(symbol)
        if (!held || !ins) {
          nextBook = { ...(nextBook ?? book) }
          delete nextBook[symbol]
          continue
        }
        let exit = armed
        const trailed = trailExit(exit, ins.price, ins.dp)
        if (trailed) {
          exit = trailed
          nextBook = { ...(nextBook ?? book) }
          nextBook[symbol] = trailed
        }
        const hit = exitHit(exit, ins.price)
        if (!hit) continue
        if (pendingBrokerExitsRef.current.has(symbol)) continue
        const brokerId = routesRef.current[ins.cls] ?? activeBrokerRef.current
        const exitVenue = brokersRef.current.find((broker) => broker.id === brokerId)
        if (exitVenue && exitVenue.kind !== 'paper') {
          void dispatchAttachedExit(
            symbol,
            ins,
            held.qty,
            hit === 'stop' ? 'Stop loss hit' : 'Take profit hit',
          )
          continue
        }
        const result = applyOrder(pf, symbol, ins.price, 'sell', held.qty)
        if (!result.ok) continue
        pf = result.portfolio
        nextBook = { ...(nextBook ?? book) }
        delete nextBook[symbol]
        exitFills.push({
          id: `exit-${Date.now()}-${symbol}`,
          ts: Date.now(),
          symbol,
          side: 'sell',
          qty: held.qty,
          price: ins.price,
          source: 'manual',
          reason:
            hit === 'stop'
              ? `Stop loss hit at ${fmtPrice(ins.price, ins.dp)}`
              : `Take profit hit at ${fmtPrice(ins.price, ins.dp)}`,
          pnl: result.pnl,
        })
      }
      if (nextBook) {
        exitsRef.current = nextBook
        setExits(nextBook)
      }
      if (exitFills.length > 0) {
        portfolioRef.current = pf
        setPortfolio(pf)
        setFills((prev) => [...exitFills, ...prev].slice(0, 160))
      }
    }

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
    dispatchAttachedExit,
    enqueueProposals,
    reviewedIntents,
    syncExits,
    logEvent,
    tradeHistory,
    withMatches,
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
        logEvent({
          kind: 'halt',
          detail: 'Desk went to the background — scans pause here and catch up on return',
        })
        return
      }
      const plan = catchUp(lastScanRef.current, Date.now())
      for (let i = 0; i < plan.scans; i += 1) step()
      lastScanRef.current = Date.now()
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

  const selectedPending =
    !engine.get(selected) && (catalogStatus.at === 0 || Boolean(catalogStatus.loading))
  const instrument = engine.get(selected) ?? engine.instruments[0]

  const holdingRows: { instrument: Instrument; holding: Holding; value: number }[] = []
  for (const [symbol, holding] of Object.entries(portfolio.holdings)) {
    const held = engine.get(symbol)
    if (held) holdingRows.push({ instrument: held, holding, value: holding.qty * held.price })
  }
  holdingRows.sort((a, b) => b.value - a.value)

  const positionsValue = holdingRows.reduce((sum, row) => sum + row.value, 0)
  const equity = portfolio.cash + positionsValue
  const unrealized = holdingRows.reduce(
    (sum, row) => sum + (row.value - row.holding.qty * row.holding.avgCost),
    0,
  )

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
    }),
    [
      agentInstruments,
      instrument,
      portfolio,
      equity,
      bot,
      settings.limits.maxQuoteAgeSec,
      activeBrokerConn,
    ],
  )

  const quotePrices: Record<string, number> = {}
  for (const ins of engine.instruments) quotePrices[ins.symbol] = ins.price
  const riskRows = holdingRows.map((row) => ({
    symbol: row.instrument.symbol,
    cls: row.instrument.cls,
    value: row.value,
    qty: row.holding.qty,
    price: row.instrument.price,
  }))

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
    if (settings.streamUrl.trim()) lines.push(`Your bridge — ${bridgeStatus.detail}`)
    lines.push(
      'US stocks use NYSE snapshots and daily history; energy stays simulated until your bridge publishes it.',
    )
    return lines.join('\n')
  })()
  const feedFailed = quoteFeed.failed.length + (streamStatus.state === 'error' ? 1 : 0)
  const feedLive = quoteFeed.live > 0 || streamStatus.state === 'live'
  const feedBadge =
    activeBrokerConn.kind !== 'paper'
      ? `${activeBrokerConn.label} linked`
      : quoteFeed.live > 0
        ? `${quoteFeed.live} quotes${feedFailed > 0 ? ` · ${feedFailed} feed errors` : ''}`
        : feedFailed > 0
          ? `${feedFailed} feed errors`
          : 'Simulated feed'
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
    bridge: bridgeStatus,
    bridgeConfigured: Boolean(settings.streamUrl.trim()),
  }

  // The risk governor, evaluated from live state so the banner and the scan
  // loop always agree. Only entries are ever blocked; exits keep running.
  const records = strategyRecords(tradeHistory)
  const dayAnchor = rollDay(governor, equity, now)
  const armedModel = STRATEGIES.find((s) => s.id === bot.strategy) ?? STRATEGIES[0]
  const tradesToday = entriesToday(tradeHistory, now)
  const losingStreak = consecutiveLosses(tradeHistory)
  const grossPct = equity > 0 ? (positionsValue / equity) * 100 : 0
  const riskBlocks = evaluateRisk({
    equity,
    startEquity: dayAnchor.startEquity,
    exposurePct: grossPct,
    positions: holdingRows.length,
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
      },
      /**
       * Who originated the order. An approved bot proposal is still a bot entry
       * for the daily entry cap, so it must not be booked as manual.
       */
      origin: 'manual' | 'bot' = 'manual',
    ): Promise<
      { ok: true; accepted?: boolean; message?: string } | { ok: false; error: string }
    > => {
      const ins = engine.get(symbol)
      if (!ins) return { ok: false, error: `${symbol} is not a listed instrument.` }
      if (!Number.isFinite(qty) || qty <= 0)
        return { ok: false, error: 'Enter a quantity above zero.' }
      if (type === 'market' && routingRef.current) {
        return { ok: false, error: 'A broker order is still being processed. Try again shortly.' }
      }
      const routedExternally = activeBrokerConn.kind !== 'paper'
      if (type === 'market' && routedExternally) {
        const maxAge = settingsRef.current.limits.maxQuoteAgeSec * 1000
        if (!ins.live || quoteStale(ins, Date.now(), maxAge)) {
          return {
            ok: false,
            error: 'A fresh live quote is required before sending an order to this broker.',
          }
        }
      }

      if (type === 'limit') {
        if (!Number.isFinite(limit) || limit <= 0) {
          return { ok: false, error: 'Enter a limit price above zero.' }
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
        }
        const next = [order, ...ordersRef.current].slice(0, 40)
        ordersRef.current = next
        setOrders(next)
        return { ok: true }
      }

      const preview = applyOrder(portfolioRef.current, ins.symbol, ins.price, side, qty)
      if (!preview.ok) return preview

      let fillQty = qty
      let fillPrice = ins.price
      let fillId: string | undefined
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
            logEvent({ kind: 'order', subject: ins.symbol, detail: routed.message })
            return { ok: false, error: routed.message }
          }
          if (routed.status === 'accepted') {
            logEvent({ kind: 'order', subject: ins.symbol, detail: routed.message })
            return { ok: true, accepted: true, message: routed.message }
          }
          if (!routed.filledQty || !routed.averagePrice) {
            const message =
              'The venue response lacked confirmed fill details. Check the venue before retrying.'
            logEvent({ kind: 'order', subject: ins.symbol, detail: message })
            return { ok: false, error: message }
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

        const result = applyOrder(portfolioRef.current, ins.symbol, fillPrice, side, fillQty)
        if (!result.ok) {
          const message = routedExternally
            ? `The venue confirmed a fill, but it could not be booked locally: ${result.error}. Reconcile before retrying.`
            : result.error
          if (routedExternally) logEvent({ kind: 'order', subject: ins.symbol, detail: message })
          return { ok: false, error: message }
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
        }
        if (side === 'sell') pendingBrokerExitsRef.current.delete(ins.symbol)
        portfolioRef.current = result.portfolio
        setPortfolio(result.portfolio)
        setFills((prev) => [...withMatches([fill]), ...prev].slice(0, 160))
        syncExits(result.portfolio, [fill])
        return { ok: true }
      } finally {
        if (routedExternally) routingRef.current = false
      }
    },
    [engine, activeBrokerConn, logEvent, syncExits, withMatches],
  )

  /** Executes an auto-desk setup immediately, or parks it for approval. */
  const executeDeskSetup = useCallback(
    async (proposal: Proposal, mode: 'auto' | 'approval') => {
      const summary = reviewSummary(proposal.reviews)
      if (!summary.complete || summary.blocked) {
        return { ok: false as const, error: reviewBlockReason(proposal.reviews) }
      }
      if (mode === 'auto' && !deskIsGreen(proposal.reviews)) {
        return {
          ok: false as const,
          error: `Auto execution needs five approves: ${summary.approve} approve, ${summary.revise} revise, ${summary.reject} reject. Queue it for approval instead.`,
        }
      }
      if (mode === 'approval') {
        const queued: Proposal = {
          ...proposal,
          id: `agent-${Date.now()}-${proposal.symbol}`,
          ts: Date.now(),
          status: 'pending',
        }
        setProposals((prev) => [queued, ...prev].slice(0, 20))
        logEvent({
          kind: 'order',
          subject: proposal.symbol,
          detail: `Agent desk queued ${proposal.strategy ?? 'the best model'} for approval.`,
        })
        return { ok: true as const, message: 'Queued for approval.' }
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
        },
        'bot',
      )
      if (!result.ok) return result
      const next = { ...botRef.current, strategy, running: true }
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
        subject: proposal.symbol,
        detail: `Agent desk executed ${strategy} on ${proposal.symbol} and started the auto desk.`,
      })
      return {
        ok: true as const,
        message: result.accepted
          ? `Sent to the venue; auto desk is scanning with ${strategy}.`
          : `Executed on the paper ledger; auto desk is scanning with ${strategy}.`,
      }
    },
    [logEvent, placeOrder],
  )

  const submitOrder = useCallback(
    async (
      side: Side,
      qty: number,
      type: OrderType,
      limit: number,
      setup?: { strategy: StrategyId; indicators: IndicatorReading[] },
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
      const reviewed = reviewManualOrder(selected, side, qty, type, limit, setup)
      if (reviewed) {
        const summary = reviewSummary(reviewed.reviews)
        const blocked = summary.blocked || !summary.complete
        logEvent({
          kind: blocked ? 'block' : 'order',
          subject: selected,
          detail: blocked
            ? reviewBlockReason(reviewed.reviews)
            : `Desk review released the manual entry: ${summary.approve} approve · ${summary.revise} revise · 0 reject.`,
        })
        const levels =
          reviewed.stopLoss && reviewed.takeProfit
            ? {
                stopLoss: reviewed.stopLoss,
                takeProfit: reviewed.takeProfit,
                rr: reviewed.rr ?? 0,
              }
            : undefined
        if (blocked) {
          return {
            ok: false,
            error: reviewBlockReason(reviewed.reviews),
            reviews: reviewed.reviews,
            levels,
          }
        }
        const reviewedSetup =
          reviewed.stopLoss && reviewed.takeProfit
            ? {
                ...setup,
                strategy: setup?.strategy ?? reviewed.strategy ?? botRef.current.strategy,
                stopLoss: reviewed.stopLoss,
                takeProfit: reviewed.takeProfit,
              }
            : setup
        const result = await placeOrder(selected, side, qty, type, limit, reviewedSetup)
        return { ...result, reviews: reviewed.reviews, levels }
      }
      return placeOrder(selected, side, qty, type, limit, setup)
    },
    [logEvent, placeOrder, reviewManualOrder, selected],
  )

  const closeSymbol = useCallback(
    async (symbol: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      const held = portfolioRef.current.holdings[symbol]
      if (!held) return { ok: false, error: `No open position in ${symbol}.` }
      return placeOrder(symbol, 'sell', held.qty, 'market', 0)
    },
    [placeOrder],
  )

  /** Records a proposal's outcome with a line explaining it. */
  const settleProposal = useCallback((id: string, status: Proposal['status'], note: string) => {
    setProposals((prev) => prev.map((p) => (p.id === id ? { ...p, status, note } : p)))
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
          notional: number
          opensPosition: boolean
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
          const activeReservations = [...approvalReservationsRef.current.values()]
          const reservedClassExposure = activeReservations
            .filter((entry) => entry.assetClass === ins.cls)
            .reduce((sum, entry) => sum + entry.notional, 0)
          const reservedExposure = activeReservations.reduce(
            (sum, entry) => sum + entry.notional,
            0,
          )
          const reservedPositions = activeReservations.filter((entry) => entry.opensPosition).length
          const reservedTradesToday = activeReservations.length
          const now = Date.now()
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
            tradesToday: entriesToday(tradeHistory, now),
            reservedTradesToday,
            opensPosition,
            equity: equityOf(portfolioRef.current),
            limits: settingsRef.current.limits,
            riskBlocks: riskBlocksRef.current,
            now,
            requiresVerifiedHistory: Boolean(venue && venue.kind !== 'paper'),
            requiresLiveQuote: Boolean(venue && venue.kind !== 'paper'),
          })
          if (gate) {
            logEvent({ kind: gate.kind, subject: ins.symbol, detail: gate.reason })
            settleProposal(id, 'expired', gate.reason)
            return
          }
          reservation = { assetClass: ins.cls, notional, opensPosition }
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
            },
            'bot',
          )
          keepReservation = Boolean(result.ok && result.accepted && reservation)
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
        approvingProposalIdsRef.current.delete(id)
      }
    },
    [engine, placeOrder, settleProposal, equityOf, logEvent, tradeHistory],
  )

  /** Applies generated script steps in order and reports what happened. */
  const runScript = useCallback(
    async (steps: ScriptStep[]): Promise<string[]> => {
      const log: string[] = []
      for (const step of steps) {
        switch (step.kind) {
          case 'order': {
            const strategy = botRef.current.strategy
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
            const reviewed = reviewManualOrder(
              step.symbol,
              step.side,
              step.qty,
              step.limit ? 'limit' : 'market',
              step.limit ?? 0,
              setup,
            )
            const blocked = reviewBlockReason(reviewed?.reviews)
            if (blocked) {
              log.push(blocked)
              logEvent({ kind: 'block', subject: step.symbol, detail: blocked })
              break
            }
            const result = await placeOrder(
              step.symbol,
              step.side,
              step.qty,
              step.limit ? 'limit' : 'market',
              step.limit ?? 0,
              reviewed?.stopLoss && reviewed.takeProfit
                ? {
                    strategy,
                    stopLoss: reviewed.stopLoss,
                    takeProfit: reviewed.takeProfit,
                  }
                : setup,
            )
            if (!result.ok) {
              log.push(`${step.symbol}: ${result.error}`)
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
              setBot((prev) => ({ ...prev, routeToBroker: false }))
              log.push('Orders route to the paper ledger.')
            } else {
              const venue = brokersRef.current.find(
                (b) => b.kind !== 'paper' && b.status === 'linked',
              )
              if (!venue) {
                log.push('No linked broker to route to — connect one first.')
              } else {
                routeBroker(venue.id)
                setBot((prev) => ({ ...prev, routeToBroker: true }))
                log.push(`Orders route to ${venue.label}.`)
              }
            }
            break
          }
        }
      }
      return log
    },
    [engine, placeOrder, closeSymbol, routeBroker, reviewManualOrder, logEvent],
  )

  // The API generated scripts call, kept fresh through a ref.
  const apiRef = useRef<KestrelApi | null>(null)
  apiRef.current = {
    order: async (symbol, side, qty) => {
      const reviewed = reviewManualOrder(symbol, side, qty, 'market', 0)
      const blocked = reviewBlockReason(reviewed?.reviews)
      if (blocked) throw new Error(blocked)
      const result = await placeOrder(
        symbol,
        side,
        qty,
        'market',
        0,
        side === 'buy'
          ? {
              strategy: botRef.current.strategy,
              stopLoss: reviewed?.stopLoss,
              takeProfit: reviewed?.takeProfit,
            }
          : undefined,
      )
      if (!result.ok) throw new Error(result.error)
    },
    limit: async (symbol, side, qty, limitPrice) => {
      const reviewed = reviewManualOrder(symbol, side, qty, 'limit', limitPrice)
      const blocked = reviewBlockReason(reviewed?.reviews)
      if (blocked) throw new Error(blocked)
      const result = await placeOrder(
        symbol,
        side,
        qty,
        'limit',
        limitPrice,
        side === 'buy'
          ? {
              strategy: botRef.current.strategy,
              stopLoss: reviewed?.stopLoss,
              takeProfit: reviewed?.takeProfit,
            }
          : undefined,
      )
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
    const next = ordersRef.current.map((order) =>
      order.id === id
        ? { ...order, status: 'cancelled' as const, note: 'Cancelled by you' }
        : order,
    )
    ordersRef.current = next
    setOrders(next)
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
    if (routingRef.current) {
      window.alert('Wait for the broker order to finish before resetting the account.')
      return
    }
    if (!window.confirm('Reset the account to $100,000, clear fills and cancel working orders?'))
      return
    const fresh = startingPortfolio()
    portfolioRef.current = fresh
    cooldownsRef.current = {}
    setPortfolio(fresh)
    setFills([])
    setTradeHistory([])
    setOrders([])
    ordersRef.current = []
    exitsRef.current = {}
    setExits({})
    setEquitySeries([])
    setFlows([])
    setProposals([])
    const freshAnchor = newDayAnchor(START_CASH, Date.now())
    governorRef.current = freshAnchor
    dayAnchorRef.current = freshAnchor
    setGovernor(freshAnchor)
    auditRef.current = []
    setAuditLog([])
    setBot((prev) => ({ ...prev, running: false }))
    logEvent({ kind: 'order', detail: 'Reset the paper account to $100,000.' })
  }

  const updateBot = (patch: Partial<BotConfig>) => setBot((prev) => ({ ...prev, ...patch }))

  const signIn = (next: Profile) => {
    saveProfile(next)
    setProfile(next)
  }

  const updateProfile = (next: Profile) => {
    saveProfile(next)
    setProfile(next)
  }

  const signOut = () => {
    clearProfile()
    setProfile(null)
    setView('trade')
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
    commitSubscription(cancelSubscriptionState(subscription.provider))
    setBillingNotice('Plan canceled. The desk is back on Scout.')
  }

  const settleCheckout = async (
    plan: PaidPlanId,
    cycle: BillingCycle,
    completion: CheckoutCompletion,
  ) => {
    let claimError = ''
    if (completion.reference) {
      setBillingNotice('Confirming payment with the billing backend...')
      try {
        const claimed = await claimBilling(
          subscription.provider,
          completion.reference,
          profile?.email ?? '',
        )
        if (claimed) {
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
      setBot((prev) => ({ ...prev, running: false }))
      changeSettings({ requireApproval: true })
      return
    }
    changeSettings({ requireApproval: false })
    setBot((prev) => ({ ...prev, running: true }))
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
  const applyState = (next: StoredState) => {
    portfolioRef.current = next.portfolio
    setPortfolio(next.portfolio)
    setFills(next.fills)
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
    cooldownsRef.current = {}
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
            state: { version: SCHEMA_VERSION, ...saved },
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
    try {
      const parsed = JSON.parse(await file.text()) as { state?: unknown }
      const candidate =
        parsed && typeof parsed === 'object' && 'state' in parsed ? parsed.state : parsed
      next = parseState(JSON.stringify(candidate))
    } catch {
      next = null
    }
    if (!next) {
      window.alert('That file is not a Kestrel backup.')
      return
    }
    if (!window.confirm('Replace the current paper account with this backup?')) return
    if (routingRef.current) {
      window.alert('Wait for the broker order to finish before restoring a backup.')
      return
    }
    applyState(next)
  }

  const change = changePct(instrument)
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
  const activeView = VIEWS.find((v) => v.id === view) ?? {
    id: view,
    label: 'Settings',
    short: 'Settings',
    hint: 'Profile & approvals',
  }
  const badgeFor = (id: ViewId) =>
    id === 'trades'
      ? holdingRows.length
      : id === 'brokers'
        ? linkedBrokers
        : id === 'settings'
          ? pendingCount
          : 0

  const paletteCommands: Command[] = [
    ...VIEWS.map((item) => ({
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
  ]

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
        <p className="error" role="alert">
          This desk could not be saved or another tab changed it. Export a backup and reload before
          continuing to avoid overwriting newer data.
        </p>
      )}

      <div className="app__body">
        {!compactNav && (
          <aside className="rail" aria-label="Terminal sections">
            <div className="rail__head">
              <span className="rail__mark" aria-hidden="true">
                K
              </span>
              <div>
                <strong>Desk</strong>
                <span>NYSE market</span>
              </div>
            </div>
            <nav className="rail__nav">
              {RAIL_GROUPS.map((group) => (
                <div className="rail__group" key={group.label}>
                  <span className="rail__label">{group.label}</span>
                  {group.ids.map((id) => {
                    const item = VIEWS.find((candidate) => candidate.id === id)
                    if (!item) return null
                    const badge = badgeFor(id)
                    return (
                      <button
                        key={id}
                        className={view === id ? 'rail__btn is-active' : 'rail__btn'}
                        aria-current={view === id ? 'page' : undefined}
                        onClick={() => setView(id)}
                      >
                        <span className="rail__icon" aria-hidden="true">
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
                            {DOCK_ICONS[id]}
                          </svg>
                        </span>
                        <span className="rail__text">
                          <strong>{item.label}</strong>
                          <small>{item.hint}</small>
                        </span>
                        {badge > 0 && <span className="rail__badge">{badge}</span>}
                      </button>
                    )
                  })}
                </div>
              ))}
            </nav>
            <div className="rail__foot">
              <span className={`rail__pulse${bot.running ? ' is-live' : ''}`} aria-hidden="true" />
              <span>{bot.running ? 'Bot running' : 'Bot idle'}</span>
            </div>
          </aside>
        )}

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
                                    instrument.liveAt ?? now,
                                  )}; chart history is ${chartHistoryVerified ? 'verified' : 'simulated'}`
                                : chartAnchored
                                  ? `Simulated tape anchored to ${historicalBars?.source}; no free live quote feed for this market`
                                  : 'No free key-less feed for this market — the tape is simulated'
                            }
                          >
                            {instrument.live
                              ? `${instrument.quoteKind === 'snapshot' ? 'Snapshot' : 'Live'} · ${instrument.source}`
                              : chartAnchored
                                ? 'Simulated tape · real close'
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
                        <span
                          className={`market__price ${change >= 0 ? 'up' : 'down'}`}
                          key={instrument.price}
                        >
                          {fmtPrice(instrument.price, instrument.dp)}
                        </span>
                        <span className={`market__chg ${change >= 0 ? 'up' : 'down'}`}>
                          {signedPct(change)} today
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
                        <b className={change >= 0 ? 'up' : 'down'}>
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
                        <dd>{fmtPrice(instrument.prevClose, instrument.dp)}</dd>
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
                      connections={brokers}
                      activeBrokerId={activeBrokerConn.id}
                      maxQuoteAgeSec={settings.limits.maxQuoteAgeSec}
                      remembered={routes[instrument.cls] === activeBrokerConn.id}
                      recommendation={ticketRecommendation}
                      pickedPrice={chartPick}
                      onRoute={routeBroker}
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
                      exit={exits[instrument.symbol]}
                      onClose={closePosition}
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
                  profile={profile}
                  settings={settings}
                  onChangeSettings={changeSettings}
                  onSaveProfile={updateProfile}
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
                />
              )}

              {view === 'trades' && (
                <div className="view">
                  <div className="view__head">
                    <div>
                      <h1 className="view__title">Current trades</h1>
                      <p className="view__sub">
                        {holdingRows.length
                          ? `${holdingRows.length} open position${holdingRows.length === 1 ? '' : 's'}`
                          : 'No open positions'}
                        {' · '}
                        {tradeHistory.length} fill{tradeHistory.length === 1 ? '' : 's'} logged
                      </p>
                    </div>
                    <span className="view__meta">{money(equity)}</span>
                  </div>

                  <div className="trades-grid">
                    <div className="stack">
                      {holdingRows.length > 0 && (
                        <TradeCharts rows={holdingRows} onSelect={setSelected} />
                      )}
                      <section className="panel">
                        <header className="panel__head">
                          <h2>Trade performance</h2>
                          <span className="panel__meta">
                            session from {clockTime(sessionStart)} · {equitySeries.length} samples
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
                      <DeskLog events={auditLog} dayChangePct={dayChangePct} />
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
                      <AccountPanel
                        portfolio={portfolio}
                        equity={equity}
                        unrealized={unrealized}
                        flows={flows}
                        onOpenSettings={() => setView('settings')}
                        onAdjust={adjustAccount}
                      />
                      <Positions rows={holdingRows} onSelect={setSelected} />
                      <TradeLog
                        fills={tradeHistory}
                        priceOf={(symbol) => engine.get(symbol)?.price}
                        onSelect={setSelected}
                      />
                    </div>
                    <div className="stack">
                      <Proposals
                        proposals={proposals}
                        onApprove={(id) => void approveProposal(id)}
                        onSkip={skipProposal}
                      />
                      <WorkingOrders
                        orders={orders}
                        onCancel={cancelOrder}
                        onSelect={setSelected}
                      />
                      <Activity fills={fills} onSelect={setSelected} />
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
                  <Reconciliation fills={tradeHistory} />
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
                    onPrepareSetup={prepareAutoSetup}
                    onExecuteSetup={executeDeskSetup}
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
                    onShowLevels={(plan: ChartPlan) => {
                      setPlanLevels({ symbol: plan.read.symbol, levels: plan.levels })
                      setSelected(plan.read.symbol)
                      setView('trade')
                    }}
                    onLevelsChange={(plan: ChartPlan) =>
                      setPlanLevels({ symbol: plan.read.symbol, levels: plan.levels })
                    }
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
            <nav className="dock" aria-label="Terminal sections">
              {VIEWS.map((item) => {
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
                    {item.id === 'bot' && bot.running && (
                      <span className="dock__live" aria-hidden="true" />
                    )}
                  </button>
                )
              })}
              <span className="dock__view">
                {activeView.label} · {activeView.hint}
              </span>
            </nav>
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
