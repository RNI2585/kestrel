import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import {
  AGENTS,
  AGENT_PROMPTS,
  answerAgentQuestion,
  deskIsGreen,
  reviewBlockReason,
  reviewSummary,
  type AgentAnswer,
  type AgentQuestionContext,
  type ProposalReview,
  type StrategyCandidate,
} from '../agents'
import { STRATEGIES } from '../bot'
import type { DeskProgress } from '../deskBatch'
import {
  loadAgentHistory,
  refreshAgentOutcomes,
  summarizeAgentPerformance,
  type AgentHistoryRecord,
} from '../agentHistory'
import type { Proposal } from '../settings'
import { clockTime, price, signedPct, units } from '../format'

type PrepareResult =
  | {
      ok: true
      proposals: Proposal[]
      candidates: StrategyCandidate[]
      target?: number
      scanned?: number
      skipped?: string[]
    }
  | { ok: false; error: string; candidates?: StrategyCandidate[] }

type ExecuteResult = { ok: true; message?: string } | { ok: false; error: string }

interface Props {
  proposals: Proposal[]
  context: AgentQuestionContext
  onPrepareSetup?: (
    symbol: string,
    count: number,
    onProgress?: (progress: DeskProgress) => void,
  ) => PrepareResult | Promise<PrepareResult>
  onExecuteSetup?: (
    proposals: Proposal[],
    mode: 'auto' | 'approval' | 'mixed',
  ) => Promise<ExecuteResult>
  /** Why the unattended bot cannot add entries yet, if a gate is active. */
  unattendedBlock?: string | null
  /** Recent scan/review events from the unattended bot. */
  botActivity?: DeskProgress[]
  onOpenSettings?: () => void
}

const VERDICT_LABEL: Record<ProposalReview['verdict'], string> = {
  approve: 'Approve',
  revise: 'Revise',
  reject: 'Reject',
}

/**
 * The five-agent desk. A proposal only reaches the operator after every agent
 * has filed an opinion; a single reject blocks approval. Each agent is also a
 * live desk contact: click one, or ask the whole desk about a market.
 */
export default function AgentsPanel({
  proposals,
  context,
  onPrepareSetup,
  onExecuteSetup,
  unattendedBlock,
  botActivity = [],
  onOpenSettings,
}: Props) {
  const pending = proposals.filter((proposal) => proposal.status === 'pending')
  const reviews = pending.flatMap((proposal) => proposal.reviews ?? [])
  const byAgent = new Map<string, ProposalReview[]>()
  for (const review of reviews) {
    byAgent.set(review.agentId, [...(byAgent.get(review.agentId) ?? []), review])
  }

  const [selectedId, setSelectedId] = useState(AGENTS[0].id)
  const [question, setQuestion] = useState('')
  const [answers, setAnswers] = useState<AgentAnswer[]>([])
  const [deskQuestion, setDeskQuestion] = useState('')
  const [deskAnswers, setDeskAnswers] = useState<AgentAnswer[]>([])
  const [launchSymbol, setLaunchSymbol] = useState('')
  const [launchCount, setLaunchCount] = useState(10)
  const [setups, setSetups] = useState<Proposal[]>([])
  const [candidates, setCandidates] = useState<StrategyCandidate[]>([])
  const [launchTarget, setLaunchTarget] = useState<number | null>(null)
  const [launchScanned, setLaunchScanned] = useState<number | null>(null)
  const [launchSkipped, setLaunchSkipped] = useState<string[]>([])
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [launchMessage, setLaunchMessage] = useState<string | null>(null)
  const [launchBusy, setLaunchBusy] = useState(false)
  const [launchProgress, setLaunchProgress] = useState<DeskProgress[]>([])
  const [history, setHistory] = useState<AgentHistoryRecord[]>(() => loadAgentHistory())
  const [historySymbol, setHistorySymbol] = useState('all')
  const [historyRegime, setHistoryRegime] = useState('all')
  const consoleRef = useRef<HTMLElement | null>(null)

  const reloadHistory = () => {
    setHistory(refreshAgentOutcomes(loadAgentHistory(), context.instruments))
  }

  useEffect(() => {
    setHistory(refreshAgentOutcomes(loadAgentHistory(), context.instruments))
  }, [context.instruments, proposals])

  const historySymbols = useMemo(
    () => [...new Set(history.map((record) => record.symbol))].sort(),
    [history],
  )
  const historyRegimes = useMemo(() => {
    const known = [
      ...new Set(history.flatMap((record) => (record.regime ? [record.regime] : []))),
    ].sort()
    return history.some((record) => !record.regime) ? [...known, 'Unknown'] : known
  }, [history])
  const filteredHistory = useMemo(
    () =>
      history.filter(
        (record) =>
          (historySymbol === 'all' || record.symbol === historySymbol) &&
          (historyRegime === 'all' || (record.regime ?? 'Unknown') === historyRegime),
      ),
    [history, historySymbol, historyRegime],
  )
  const performance = useMemo(() => summarizeAgentPerformance(filteredHistory), [filteredHistory])

  const selected = AGENTS.find((agent) => agent.id === selectedId) ?? AGENTS[0]
  const current = useMemo(
    () => answerAgentQuestion(selected.id, '', context),
    [selected.id, context],
  )
  const strategyName =
    STRATEGIES.find((strategy) => strategy.id === context.strategy)?.name ?? context.strategy
  const prompts = (AGENT_PROMPTS[selected.id] ?? []).map((prompt) =>
    prompt.split('{symbol}').join(context.instrument.symbol),
  )

  useEffect(() => {
    setAnswers([])
    setDeskQuestion('')
    setDeskAnswers([])
    setQuestion('')
    setLaunchSymbol('')
    setSetups([])
    setCandidates([])
    setLaunchTarget(null)
    setLaunchScanned(null)
    setLaunchSkipped([])
    setLaunchError(null)
    setLaunchMessage(null)
    setLaunchProgress([])
  }, [context.instrument.symbol])

  const ask = (agentId: string, raw: string) => {
    const text = raw.trim()
    if (!text) return
    const answer = answerAgentQuestion(agentId, text, context)
    setAnswers((prev) => [answer, ...prev].slice(0, 10))
  }

  const askSelected = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    ask(selected.id, question)
    setQuestion('')
  }

  const askAll = () => {
    const text = question.trim()
    if (!text) return
    setDeskQuestion(text)
    setDeskAnswers(AGENTS.map((agent) => answerAgentQuestion(agent.id, text, context)))
    setQuestion('')
  }

  const chooseAgent = (id: string) => {
    setSelectedId(id)
    setQuestion('')
    setDeskAnswers([])
    const node = consoleRef.current
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }

  const quickAsk = (prompt: string) => {
    ask(selected.id, prompt)
  }

  const prepareSetup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!onPrepareSetup || launchBusy) return
    setLaunchBusy(true)
    setSetups([])
    setCandidates([])
    setLaunchTarget(null)
    setLaunchScanned(null)
    setLaunchSkipped([])
    setLaunchError(null)
    setLaunchMessage(null)
    setLaunchProgress([])
    const symbol = launchSymbol.trim().toUpperCase()
    try {
      const result = await onPrepareSetup(symbol, launchCount, (progress) => {
        setLaunchProgress((prev) => [...prev, progress].slice(-24))
      })
      if (!result.ok) {
        setLaunchError(result.error)
        setCandidates(result.candidates ?? [])
      } else {
        setSetups(result.proposals)
        setCandidates(result.candidates)
        setLaunchTarget(result.target ?? result.proposals.length)
        setLaunchScanned(result.scanned ?? null)
        setLaunchSkipped(result.skipped ?? [])
      }
    } catch (error) {
      setLaunchError(error instanceof Error ? error.message : String(error))
    } finally {
      reloadHistory()
      setLaunchBusy(false)
    }
  }

  const greenSetups = setups.filter((proposal) => deskIsGreen(proposal.reviews))
  const readySetups = setups.filter((proposal) => {
    const summary = reviewSummary(proposal.reviews)
    return summary.complete && !summary.blocked
  })
  const queuedSetups = readySetups.length - greenSetups.length

  const executeSetup = async (mode: 'auto' | 'approval' | 'mixed') => {
    if (!onExecuteSetup || launchBusy) return
    const targets = mode === 'auto' ? greenSetups : readySetups
    if (targets.length === 0) return
    setLaunchBusy(true)
    setLaunchError(null)
    try {
      const result = await onExecuteSetup(targets, mode)
      if (result.ok) {
        setLaunchMessage(result.message ?? 'Setups sent to the auto desk.')
        setSetups([])
        setCandidates([])
        setLaunchTarget(null)
        setLaunchScanned(null)
        setLaunchSkipped([])
      } else {
        setLaunchError(result.error)
      }
    } catch (error) {
      setLaunchError(error instanceof Error ? error.message : String(error))
    } finally {
      reloadHistory()
      setLaunchBusy(false)
    }
  }

  const launchShort = launchTarget !== null && setups.length < launchTarget

  return (
    <div className="agents">
      <section className="panel agents__intro">
        <div>
          <span className="kicker">Five independent mandates</span>
          <h2>No order reaches the tape alone.</h2>
          <p>
            Each proposal is circulated to research, design, risk, sentiment and execution. All five
            opinions are attached before the operator can approve; any reject is a hard stop. Click
            an agent to ask about the selected market, or put one question to the whole desk.
          </p>
        </div>
        <div className="agents__pipeline" aria-label="Review pipeline">
          {AGENTS.map((agent, index) => (
            <button
              key={agent.id}
              type="button"
              className={`agents__step${selected.id === agent.id ? ' is-active' : ''}`}
              onClick={() => chooseAgent(agent.id)}
              aria-pressed={selected.id === agent.id}
            >
              <span className="agents__step-index">{String(index + 1).padStart(2, '0')}</span>
              <span style={{ color: agent.accent }}>{agent.name}</span>
              <small>{agent.role}</small>
            </button>
          ))}
        </div>
      </section>

      {onPrepareSetup && (
        <section className="panel agents__launch">
          <header className="panel__head">
            <div>
              <span className="kicker">Auto desk launch</span>
              <h2>Let the desk pick the best setup</h2>
            </div>
            <span className="panel__meta">Five-agent review</span>
          </header>
          <p className="hint">
            Leave the market blank to scan every enabled instrument, or name one market. The desk
            ranks the strongest long setups, sizes each leg inside your position and exposure
            limits, and runs all five reviews before anything reaches the tape. The trade count is
            capped by Setup → Max open positions and Max entries a day.
          </p>
          <form className="agents__launch-form" onSubmit={prepareSetup}>
            <label htmlFor="agents-launch-market">
              <span>Market (optional)</span>
              <input
                id="agents-launch-market"
                aria-label="Market (optional)"
                value={launchSymbol}
                onChange={(event) => setLaunchSymbol(event.target.value.toUpperCase())}
                placeholder="Any market"
                list="agents-launch-markets"
                autoComplete="off"
              />
              <datalist id="agents-launch-markets">
                {/* Suggestions are capped; any listed symbol can still be typed. */}
                {context.instruments.slice(0, 200).map((item) => (
                  <option key={item.symbol} value={item.symbol}>
                    {item.name}
                  </option>
                ))}
              </datalist>
            </label>
            <label className="agents__launch-count" htmlFor="agents-launch-count">
              <span>Trades</span>
              <input
                id="agents-launch-count"
                aria-label="Trades"
                type="number"
                min={1}
                max={30}
                step={1}
                value={launchCount}
                onChange={(event) =>
                  setLaunchCount(Math.max(1, Math.min(30, Number(event.target.value) || 1)))
                }
              />
            </label>
            <button className="submit" type="submit" disabled={launchBusy}>
              {launchBusy ? 'Scanning…' : 'Prepare desk'}
            </button>
          </form>

          <DeskLiveWire
            title={launchBusy ? 'Desk is live' : 'Desk wire'}
            busy={launchBusy}
            progress={launchProgress}
            empty="Waiting for the first scan pass…"
          />
          {botActivity.length > 0 && (
            <DeskLiveWire
              title="Bot wire"
              busy={false}
              progress={botActivity}
              empty="The bot has not scanned since this session started."
              bot
            />
          )}

          {launchError && (
            <p className="agents__launch-error" role="alert">
              {launchError}
            </p>
          )}
          {launchMessage && (
            <p className="agents__launch-message" role="status">
              {launchMessage}
            </p>
          )}
          {unattendedBlock && (
            <p className="agents__launch-gate">
              <span>Unattended bot paused: {unattendedBlock}.</span>
              {onOpenSettings && (
                <button className="agents__link" type="button" onClick={onOpenSettings}>
                  Open Setup
                </button>
              )}
            </p>
          )}

          {setups.length > 0 && (
            <>
              <div className="agents__launch-summary">
                <strong>
                  {setups.length} setup{setups.length === 1 ? '' : 's'} prepared
                </strong>
                <span>
                  {launchScanned !== null ? `${launchScanned} markets scanned` : 'Universe scan'}
                  {launchTarget !== null ? ` · target ${launchTarget}` : ''}
                </span>
              </div>
              {launchShort && (
                <p className="agents__launch-message">
                  Only {setups.length} of {launchTarget} available slots fit the current risk
                  settings. Executing on auto lets the desk keep scanning for the remaining slots.
                </p>
              )}
              <div className="agents__launch-list">
                {setups.map((item) => {
                  const summary = reviewSummary(item.reviews)
                  const blocked = summary.blocked || !summary.complete
                  const green = deskIsGreen(item.reviews)
                  const strategy = item.strategy
                    ? STRATEGIES.find((entry) => entry.id === item.strategy)
                    : undefined
                  const instrument = context.instruments.find(
                    (entry) => entry.symbol === item.symbol,
                  )
                  const dp = instrument
                    ? instrument.price < 1
                      ? Math.max(instrument.dp, 4)
                      : instrument.dp
                    : 2
                  const historySource =
                    item.historySource ?? (instrument?.historyVerified ? 'verified' : 'simulated')
                  return (
                    <div className="agents__launch-preview" key={item.id}>
                      <div className="agents__launch-head">
                        <div>
                          <strong>
                            {item.symbol} · {strategy?.name ?? item.strategy}
                          </strong>
                          <span>{item.reason}</span>
                        </div>
                        <div className="agents__launch-flags">
                          <span className={`agents__history-source is-${historySource}`}>
                            {historySource === 'verified' ? 'Verified bars' : 'Simulated bars'}
                          </span>
                          <span
                            className={blocked ? 'is-reject' : green ? 'is-approve' : 'is-revise'}
                          >
                            {blocked ? 'Blocked' : green ? 'Cleared' : 'Revise'}
                          </span>
                        </div>
                      </div>
                      <dl className="agents__launch-levels">
                        <div>
                          <dt>Entry</dt>
                          <dd>{price(item.price, dp)}</dd>
                        </div>
                        <div>
                          <dt>Stop</dt>
                          <dd>{price(item.stopLoss ?? 0, dp)}</dd>
                        </div>
                        <div>
                          <dt>Target</dt>
                          <dd>{price(item.takeProfit ?? 0, dp)}</dd>
                        </div>
                        <div>
                          <dt>Size</dt>
                          <dd>{units(item.qty)}</dd>
                        </div>
                        <div>
                          <dt>R:R</dt>
                          <dd>1:{(item.rr ?? 0).toFixed(2)}</dd>
                        </div>
                      </dl>
                      <div className="agents__opinions">
                        {(item.reviews ?? []).map((review) => (
                          <span
                            key={review.agentId}
                            className={`agents__opinion is-${review.verdict}`}
                            title={review.comment}
                          >
                            {review.agentName} · {VERDICT_LABEL[review.verdict]}
                          </span>
                        ))}
                      </div>
                      {blocked && (
                        <p className="agents__launch-error">{reviewBlockReason(item.reviews)}</p>
                      )}
                    </div>
                  )
                })}
              </div>
              {onExecuteSetup && (
                <div className="agents__launch-actions">
                  <button
                    className="submit"
                    type="button"
                    disabled={greenSetups.length === 0 || launchBusy}
                    title={
                      greenSetups.length > 0
                        ? 'Fill the setups with five unanimous approvals'
                        : 'Auto execution needs all five agents to approve each setup'
                    }
                    onClick={() => void executeSetup('auto')}
                  >
                    Execute {greenSetups.length} on auto desk
                  </button>
                  {greenSetups.length > 0 && queuedSetups > 0 && (
                    <button
                      className="mini-btn"
                      type="button"
                      disabled={launchBusy}
                      title="Fill the unanimous setups and park the reviewed remainder for approval"
                      onClick={() => void executeSetup('mixed')}
                    >
                      Execute {greenSetups.length} + queue {queuedSetups}
                    </button>
                  )}
                  <button
                    className="mini-btn"
                    type="button"
                    disabled={readySetups.length === 0 || launchBusy}
                    onClick={() => void executeSetup('approval')}
                  >
                    Queue {readySetups.length} for approval
                  </button>
                </div>
              )}
              {setups.length > 0 && greenSetups.length === 0 && (
                <p className="agents__launch-error">
                  No setup has five unanimous approvals yet. Queue the reviewed batch for approval,
                  or leave the auto desk scanning for a cleaner signal.
                </p>
              )}
              {launchSkipped.length > 0 && (
                <details className="agents__candidates">
                  <summary>{launchSkipped.length} candidates skipped by the governor</summary>
                  <ul>
                    {launchSkipped.slice(0, 8).map((reason) => (
                      <li key={reason}>
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}

          {candidates.length > 0 && (
            <details className="agents__candidates">
              <summary>{candidates.length} strategies scored</summary>
              <ul>
                {candidates.slice(0, 5).map((candidate) => (
                  <li key={`${candidate.symbol ?? ''}-${candidate.strategy}`}>
                    <span>
                      {candidate.symbol ? `${candidate.symbol} · ` : ''}
                      {candidate.name}
                    </span>
                    <span className={candidate.dir === 1 ? 'is-approve' : ''}>
                      {candidate.dir === 1
                        ? `Long · ${signedPct(candidate.backtestPct)} · ${candidate.trades} trades`
                        : `No long · ${candidate.signal}`}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <div className="agents__grid">
        {AGENTS.map((agent) => {
          const opinions = byAgent.get(agent.id) ?? []
          const summary = reviewSummary(opinions)
          return (
            <button
              key={agent.id}
              type="button"
              className={`panel agent${selected.id === agent.id ? ' is-active' : ''}`}
              style={{ '--agent': agent.accent } as CSSProperties}
              onClick={() => chooseAgent(agent.id)}
              aria-pressed={selected.id === agent.id}
              aria-label={`Ask ${agent.name} about ${context.instrument.symbol}`}
            >
              <span className="agent__head">
                <span className="agent__avatar" aria-hidden="true">
                  {agent.name.slice(0, 1)}
                </span>
                <span className="agent__identity">
                  <span className="agent__name">{agent.name}</span>
                  <span className="agent__role">
                    {agent.tagline} · {agent.role}
                  </span>
                </span>
                <span className="agent__count">{opinions.length} reads</span>
              </span>
              <span className="agent__lens">{agent.lens}</span>
              <span className="agent__tally">
                <span className="is-approve">{summary.approve} approve</span>
                <span className="is-revise">{summary.revise} revise</span>
                <span className="is-reject">{summary.reject} reject</span>
              </span>
              <span className="agent__cta">Ask {agent.name} →</span>
            </button>
          )
        })}
      </div>

      <section
        ref={consoleRef}
        className="panel agent-console"
        style={{ '--agent': selected.accent } as CSSProperties}
      >
        <header className="agent-console__head">
          <div className="agent-console__identity">
            <span className="agent__avatar" aria-hidden="true">
              {selected.name.slice(0, 1)}
            </span>
            <div>
              <span className="kicker">Current read · {current.symbol}</span>
              <h2>
                {selected.name} · {strategyName}
              </h2>
              <p>{selected.lens}</p>
            </div>
          </div>
          <span className="agent-console__confidence">{current.confidence}% confidence</span>
        </header>

        <div className="agent-console__grid">
          <div>
            <p className="agent-console__answer" aria-live="polite">
              {current.answer}
            </p>
            <ul className="agent-console__facts">
              {current.facts.map((fact) => (
                <li key={fact.label}>
                  <span>{fact.label}</span>
                  <strong>{fact.value}</strong>
                </li>
              ))}
            </ul>
            <div className="agent-console__prompts">
              {prompts.map((prompt) => (
                <button key={prompt} type="button" onClick={() => quickAsk(prompt)}>
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <form className="agent-console__ask" onSubmit={askSelected}>
            <label htmlFor="agent-question">Ask {selected.name} about the market</label>
            <input
              id="agent-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              placeholder={`e.g. Is ${context.instrument.symbol} a buy here?`}
              autoComplete="off"
            />
            <div className="agent-console__actions">
              <button type="submit">Ask {selected.name}</button>
              <button type="button" className="ghost-btn" onClick={askAll}>
                Ask all five
              </button>
            </div>
            <p className="hint">
              Answers use the same live desk snapshot as the review pipeline: price, strategy, risk
              budget, quote age and position.
            </p>
          </form>
        </div>

        {answers.length > 0 && (
          <div className="agent-console__log" aria-live="polite">
            <h3>Conversation</h3>
            {answers.map((answer, index) => (
              <article key={`${answer.createdAt}-${index}`} className="agent-console__message">
                <div>
                  <span className="agent-console__question">
                    {answer.symbol} · {answer.question}
                  </span>
                  <span className="agent-console__answer-meta">{answer.confidence}%</span>
                </div>
                <p>{answer.answer}</p>
              </article>
            ))}
          </div>
        )}
      </section>

      {deskAnswers.length > 0 && (
        <section className="panel agents__huddle">
          <header className="panel__head">
            <h2>Desk huddle</h2>
            <span className="panel__meta">{deskQuestion}</span>
          </header>
          <div className="agents__huddle-grid">
            {deskAnswers.map((answer) => {
              const agent = AGENTS.find((item) => item.id === answer.agentId) ?? AGENTS[0]
              return (
                <article
                  key={answer.agentId}
                  className="agents__huddle-card"
                  style={{ '--agent': agent.accent } as CSSProperties}
                >
                  <header>
                    <strong>{answer.agentName}</strong>
                    <span>{answer.confidence}%</span>
                  </header>
                  <p>{answer.answer}</p>
                </article>
              )
            })}
          </div>
        </section>
      )}

      <section className="panel agents__queue">
        <header className="panel__head">
          <h2>Review queue</h2>
          <span className="panel__meta">
            {pending.length === 0
              ? 'Queue clear'
              : `${pending.length} proposal${pending.length === 1 ? '' : 's'} waiting`}
          </span>
        </header>
        {pending.length === 0 ? (
          <p className="hint">
            Start the bot in approval mode and reviewed proposals will appear here.
          </p>
        ) : (
          <ul className="agents__proposals">
            {pending.map((proposal) => {
              const summary = reviewSummary(proposal.reviews)
              return (
                <li key={proposal.id} className={summary.blocked ? 'is-blocked' : ''}>
                  <div className="agents__proposal-head">
                    <strong>{proposal.symbol}</strong>
                    <span className={`proposal__side proposal__side--${proposal.side}`}>
                      {proposal.side === 'buy' ? 'Buy' : 'Sell'}
                    </span>
                    <span>{proposal.reason}</span>
                    <span className="agents__proposal-time">{clockTime(proposal.ts)}</span>
                  </div>
                  <div className="agents__opinions">
                    {(proposal.reviews ?? []).map((review) => (
                      <span
                        key={review.agentId}
                        className={`agents__opinion is-${review.verdict}`}
                        title={review.comment}
                      >
                        {review.agentName} · {VERDICT_LABEL[review.verdict]}
                      </span>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="panel agents__accountability">
        <header className="panel__head">
          <div>
            <span className="kicker">Agent accountability</span>
            <h2>Opinions are kept with their outcomes</h2>
          </div>
          <span className="panel__meta">
            {filteredHistory.length}/{history.length} reviewed proposals
          </span>
        </header>
        <p className="hint">
          A closed trade resolves the opening review with its exit price and realized P&amp;L. A
          still-open fill is marked to market after a minute. Reviews that never filled stay pending
          until they expire.
        </p>
        <div className="agents__filters">
          <label>
            <span>Market</span>
            <select
              aria-label="Filter agent performance by market"
              value={historySymbol}
              onChange={(event) => setHistorySymbol(event.target.value)}
            >
              <option value="all">All markets</option>
              {historySymbols.map((symbol) => (
                <option key={symbol} value={symbol}>
                  {symbol}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Regime</span>
            <select
              aria-label="Filter agent performance by regime"
              value={historyRegime}
              onChange={(event) => setHistoryRegime(event.target.value)}
            >
              <option value="all">All regimes</option>
              {historyRegimes.map((regime) => (
                <option key={regime} value={regime}>
                  {regime}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="agents__history">
          {performance.map((entry) => (
            <div className="agents__history-row" key={entry.agentId}>
              <strong>{entry.agentName}</strong>
              <span>{entry.role}</span>
              <span>{entry.approve} approve</span>
              <span>{entry.reject} reject</span>
              <span>{entry.filled} filled</span>
              <span className="agents__history-rate">
                {entry.hitRate === null ? '—' : `${Math.round(entry.hitRate * 100)}% hit`}
              </span>
            </div>
          ))}
          {performance.length === 0 && (
            <p className="hint">
              {history.length === 0
                ? 'No reviews recorded yet. Prepare a desk batch to start the ledger.'
                : 'No reviews match these filters.'}
            </p>
          )}
        </div>
        {filteredHistory.length > 0 && (
          <ul className="agents__reviews" aria-label="Recent reviewed proposals">
            {filteredHistory.slice(0, 12).map((record) => (
              <li key={record.id}>
                <strong>{record.symbol}</strong>
                <span>{record.regime ?? 'Unknown'}</span>
                <span className={`agents__outcome is-${record.outcome}`}>{record.outcome}</span>
                <span>{record.movePct === undefined ? '—' : signedPct(record.movePct)}</span>
                <span className="agents__proposal-reason">
                  {record.exitReason ??
                    (record.exitAt
                      ? 'Closed'
                      : record.outcome === 'filled'
                        ? 'Open · marked to market'
                        : '—')}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function DeskLiveWire({
  title,
  busy,
  progress,
  empty,
  bot = false,
}: {
  title: string
  busy: boolean
  progress: DeskProgress[]
  empty: string
  bot?: boolean
}) {
  const latest = progress[progress.length - 1]
  const latestReviews = [...progress].reverse().find((item) => item.reviews)?.reviews
  const phase = latest?.phase
  if (!busy && progress.length === 0) return null
  return (
    <div
      className={`agents__live${bot ? ' agents__live--bot' : ''}`}
      aria-live="polite"
      aria-busy={busy}
    >
      <div className="agents__live-head">
        <strong>{title}</strong>
        <span>{latest?.message ?? empty}</span>
      </div>
      <div className="agents__live-agents">
        {AGENTS.map((agent) => {
          const review = latestReviews?.find((item) => item.agentId === agent.id)
          const state = review
            ? review.verdict
            : !busy
              ? 'idle'
              : phase === 'review'
                ? 'reviewing'
                : phase === 'scan' || phase === 'rank'
                  ? agent.id === 'atlas'
                    ? 'scanning'
                    : 'waiting'
                  : 'waiting'
          return (
            <div
              key={agent.id}
              className={`agents__live-agent is-${state}`}
              style={{ '--agent': agent.accent } as CSSProperties}
            >
              <span>{agent.name}</span>
              <small>
                {review
                  ? VERDICT_LABEL[review.verdict]
                  : state === 'reviewing'
                    ? 'Reviewing'
                    : state === 'scanning'
                      ? 'Scanning'
                      : state === 'waiting'
                        ? 'Waiting'
                        : 'Idle'}
              </small>
              {review && <p>{review.comment}</p>}
            </div>
          )
        })}
      </div>
      <ol className="agents__live-log">
        {progress.slice(-8).map((item, index) => (
          <li key={`${item.phase}-${item.symbol ?? ''}-${index}`}>{item.message}</li>
        ))}
      </ol>
    </div>
  )
}
