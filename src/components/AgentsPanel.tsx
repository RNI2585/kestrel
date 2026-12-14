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
import type { Proposal } from '../settings'
import { clockTime, price, signedPct, units } from '../format'

type PrepareResult =
  | { ok: true; proposal: Proposal; candidates: StrategyCandidate[] }
  | { ok: false; error: string; candidates?: StrategyCandidate[] }

type ExecuteResult = { ok: true; message?: string } | { ok: false; error: string }

interface Props {
  proposals: Proposal[]
  context: AgentQuestionContext
  onPrepareSetup?: (symbol: string) => PrepareResult
  onExecuteSetup?: (proposal: Proposal, mode: 'auto' | 'approval') => Promise<ExecuteResult>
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
export default function AgentsPanel({ proposals, context, onPrepareSetup, onExecuteSetup }: Props) {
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
  const [launchSymbol, setLaunchSymbol] = useState(context.instrument.symbol)
  const [setup, setSetup] = useState<Proposal | null>(null)
  const [candidates, setCandidates] = useState<StrategyCandidate[]>([])
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [launchMessage, setLaunchMessage] = useState<string | null>(null)
  const [launchBusy, setLaunchBusy] = useState(false)
  const consoleRef = useRef<HTMLElement | null>(null)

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
    setLaunchSymbol(context.instrument.symbol)
    setSetup(null)
    setCandidates([])
    setLaunchError(null)
    setLaunchMessage(null)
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

  const prepareSetup = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!onPrepareSetup || launchBusy) return
    setLaunchBusy(true)
    setSetup(null)
    setCandidates([])
    setLaunchError(null)
    setLaunchMessage(null)
    const symbol = launchSymbol.trim().toUpperCase()
    window.setTimeout(() => {
      try {
        const result = onPrepareSetup(symbol)
        if (!result.ok) {
          setLaunchError(result.error)
          setCandidates(result.candidates ?? [])
        } else {
          setSetup(result.proposal)
          setCandidates(result.candidates)
        }
      } catch (error) {
        setLaunchError(error instanceof Error ? error.message : String(error))
      } finally {
        setLaunchBusy(false)
      }
    }, 20)
  }

  const executeSetup = async (mode: 'auto' | 'approval') => {
    if (!setup || !onExecuteSetup || launchBusy) return
    setLaunchBusy(true)
    setLaunchError(null)
    try {
      const result = await onExecuteSetup(setup, mode)
      if (result.ok) {
        setLaunchMessage(result.message ?? 'Setup sent to the auto desk.')
        setSetup(null)
      } else {
        setLaunchError(result.error)
      }
    } catch (error) {
      setLaunchError(error instanceof Error ? error.message : String(error))
    } finally {
      setLaunchBusy(false)
    }
  }

  const setupSummary = setup ? reviewSummary(setup.reviews) : null
  const setupBlocked = setupSummary ? setupSummary.blocked || !setupSummary.complete : true
  const setupGreen = setup ? deskIsGreen(setup.reviews) : false
  const setupStrategy = setup?.strategy
    ? STRATEGIES.find((strategy) => strategy.id === setup.strategy)
    : undefined
  const setupInstrument = setup
    ? context.instruments.find((item) => item.symbol === setup.symbol)
    : undefined
  const setupDp = setupInstrument?.dp ?? 2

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
            Score every strategy that trades the market, take the highest-ranked long signal, build
            the entry with desk exits, and run the full five-agent review before launching.
          </p>
          <form className="agents__launch-form" onSubmit={prepareSetup}>
            <label htmlFor="agents-launch-market">
              <span>Market</span>
              <input
                id="agents-launch-market"
                value={launchSymbol}
                onChange={(event) => setLaunchSymbol(event.target.value.toUpperCase())}
                placeholder="BTC"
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
            <button className="submit" type="submit" disabled={launchBusy}>
              {launchBusy ? 'Scoring…' : 'Prepare best setup'}
            </button>
          </form>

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

          {setup && setupSummary && (
            <div className="agents__launch-preview">
              <div className="agents__launch-head">
                <div>
                  <strong>
                    {setup.symbol} · {setupStrategy?.name ?? setup.strategy}
                  </strong>
                  <span>{setup.reason}</span>
                </div>
                <span className={setupBlocked ? 'is-reject' : 'is-approve'}>
                  {setupBlocked ? 'Blocked' : 'Cleared'}
                </span>
              </div>
              <dl className="agents__launch-levels">
                <div>
                  <dt>Entry</dt>
                  <dd>{price(setup.price, setupDp)}</dd>
                </div>
                <div>
                  <dt>Stop</dt>
                  <dd>{price(setup.stopLoss ?? 0, setupDp)}</dd>
                </div>
                <div>
                  <dt>Target</dt>
                  <dd>{price(setup.takeProfit ?? 0, setupDp)}</dd>
                </div>
                <div>
                  <dt>Size</dt>
                  <dd>{units(setup.qty)}</dd>
                </div>
                <div>
                  <dt>R:R</dt>
                  <dd>1:{(setup.rr ?? 0).toFixed(2)}</dd>
                </div>
              </dl>
              <div className="agents__opinions">
                {(setup.reviews ?? []).map((review) => (
                  <span
                    key={review.agentId}
                    className={`agents__opinion is-${review.verdict}`}
                    title={review.comment}
                  >
                    {review.agentName} · {VERDICT_LABEL[review.verdict]}
                  </span>
                ))}
              </div>
              {setupBlocked && (
                <p className="agents__launch-error">{reviewBlockReason(setup.reviews)}</p>
              )}
              {!setupBlocked && !setupGreen && (
                <p className="agents__launch-error">
                  Auto execution needs all five agents to approve. Queue this setup for approval or
                  wait for a unanimous review.
                </p>
              )}
              {onExecuteSetup && (
                <div className="agents__launch-actions">
                  <button
                    className="submit"
                    type="button"
                    disabled={setupBlocked || !setupGreen || launchBusy}
                    title={
                      setupGreen
                        ? 'All five agents approved this setup'
                        : 'Auto execution needs all five agents to approve'
                    }
                    onClick={() => void executeSetup('auto')}
                  >
                    Execute on auto desk
                  </button>
                  <button
                    className="mini-btn"
                    type="button"
                    disabled={setupBlocked || launchBusy}
                    onClick={() => void executeSetup('approval')}
                  >
                    Queue for approval
                  </button>
                </div>
              )}
            </div>
          )}

          {candidates.length > 0 && (
            <details className="agents__candidates">
              <summary>{candidates.length} strategies scored</summary>
              <ul>
                {candidates.slice(0, 5).map((candidate) => (
                  <li key={candidate.strategy}>
                    <span>{candidate.name}</span>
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
    </div>
  )
}
