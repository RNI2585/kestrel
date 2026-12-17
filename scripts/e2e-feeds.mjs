/**
 * Deterministic market-data responses for the browser smoke test.
 *
 * The app still exercises its real fetch/parse/fallback paths; only the public
 * provider responses are replaced. This keeps CI from depending on Yahoo,
 * Coinbase, Kraken, gold-api, or open.er-api availability.
 */

const DAY = 86_400_000

function hash(text) {
  let value = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return Math.abs(value)
}

function basePrice(symbol) {
  return 40 + (hash(symbol) % 460)
}

function intervalMs(interval) {
  const value = String(interval || '1d')
  if (value.endsWith('m')) return Number.parseInt(value, 10) * 60_000
  if (value.endsWith('h')) return Number.parseInt(value, 10) * 3_600_000
  if (value.endsWith('d')) return Number.parseInt(value, 10) * DAY
  if (value.endsWith('wk')) return Number.parseInt(value, 10) * 7 * DAY
  return DAY
}

function makeBars(symbol, interval, count, now) {
  const step = intervalMs(interval)
  const base = basePrice(symbol)
  const bars = []
  let close = base
  for (let index = 0; index < count; index += 1) {
    const drift = Math.sin((index + hash(symbol)) / 11) * 0.004
    const open = close
    close = Math.max(1, open * (1 + drift + 0.0004))
    const high = Math.max(open, close) * 1.006
    const low = Math.min(open, close) * 0.994
    bars.push({
      time: now - (count - 1 - index) * step,
      open,
      high,
      low,
      close,
      volume: 10_000 + (hash(symbol) % 50_000) + index * 17,
    })
  }
  return bars
}

function yahooBody(target, now) {
  const url = new URL(target)
  const symbol = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || 'TEST')
  const interval = url.searchParams.get('interval') || '1d'
  const bars = makeBars(symbol, interval, 420, now)
  const last = bars[bars.length - 1]
  const previous = bars[bars.length - 2] || last
  return {
    chart: {
      result: [
        {
          meta: {
            currency: 'USD',
            symbol,
            regularMarketPrice: last.close,
            chartPreviousClose: previous.close,
            regularMarketTime: Math.floor(last.time / 1000),
          },
          timestamp: bars.map((bar) => Math.floor(bar.time / 1000)),
          indicators: {
            quote: [
              {
                open: bars.map((bar) => bar.open),
                high: bars.map((bar) => bar.high),
                low: bars.map((bar) => bar.low),
                close: bars.map((bar) => bar.close),
                volume: bars.map((bar) => bar.volume),
              },
            ],
          },
        },
      ],
      error: null,
    },
  }
}

function nyseBody(symbol, now) {
  const bars = makeBars(symbol, '1d', 420, now)
  const last = bars[bars.length - 1]
  const previous = bars[bars.length - 2] || last
  return {
    quote: {
      exchg: 'NYSE',
      dispname: symbol,
      last: String(last.close),
      prev: String(previous.close),
      change: String(last.close - previous.close),
      pctchg: String(((last.close - previous.close) / previous.close) * 100),
      volume: String(last.volume),
      time: new Date(last.time).toUTCString(),
    },
    quoteHistory: {
      symbol,
      historyList: bars.map((bar) => ({
        date: new Date(bar.time).toISOString().slice(0, 10).replace(/-/g, '/'),
        open: String(bar.open),
        high: String(bar.high),
        low: String(bar.low),
        close: String(bar.close),
        volume: String(bar.volume),
        openInterest: '0',
      })),
    },
  }
}

function coinbaseBody(requestUrl, now) {
  const url = new URL(requestUrl)
  const symbol = decodeURIComponent(url.pathname.split('/')[2] || 'BTC').replace('-USD', '')
  const granularity = Number(url.searchParams.get('granularity') || 3600)
  const step = granularity * 1000
  const bars = makeBars(symbol, `${granularity / 60}m`, 300, now)
  return bars
    .map((bar) => [Math.floor(bar.time / 1000), bar.low, bar.high, bar.open, bar.close, bar.volume])
    .reverse()
}

function krakenBody(requestUrl, now) {
  const url = new URL(requestUrl)
  const pair = url.searchParams.get('pair') || 'XBTUSD'
  const minutes = Number(url.searchParams.get('interval') || 60)
  const bars = makeBars(pair, `${minutes}m`, 300, now)
  return {
    error: [],
    result: {
      [pair]: bars.map((bar) => [
        Math.floor(bar.time / 1000),
        String(bar.open),
        String(bar.high),
        String(bar.low),
        String(bar.close),
        String(bar.close),
        String(bar.volume),
        1,
      ]),
      last: Math.floor(now / 1000),
    },
  }
}

function newsBody(symbol, now) {
  return {
    news: [
      {
        title: `${symbol} holds steady as buyers return`,
        publisher: 'Fixture Wire',
        link: `https://example.test/${symbol}`,
        providerPublishTime: Math.floor(now / 1000),
      },
    ],
  }
}

async function fulfillJson(route, payload, status = 200) {
  await route.fulfill({
    status,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify(payload),
  })
}

export async function installMockFeeds(page, base = 'http://127.0.0.1') {
  const now = Date.now()
  const baseOrigin = new URL(base).origin

  await page.route('**/*', async (route) => {
    const requestUrl = route.request().url()
    const url = new URL(requestUrl)
    if (url.origin === baseOrigin) {
      if (url.pathname === '/api/history') {
        const target = url.searchParams.get('url') || ''
        await fulfillJson(route, yahooBody(target, now))
        return
      }
      if (url.pathname === '/api/nyse') {
        const symbol = (url.searchParams.get('symbol') || 'JPM').toUpperCase()
        await fulfillJson(route, nyseBody(symbol, now))
        return
      }
      if (url.pathname === '/api/news') {
        const symbol = (url.searchParams.get('symbol') || 'TEST').toUpperCase()
        await fulfillJson(route, newsBody(symbol, now))
        return
      }
      await route.continue()
      return
    }

    if (
      url.hostname === 'query1.finance.yahoo.com' ||
      url.hostname === 'query2.finance.yahoo.com'
    ) {
      await fulfillJson(route, yahooBody(requestUrl, now))
      return
    }
    if (url.hostname === 'api.exchange.coinbase.com') {
      if (url.pathname.includes('/stats')) {
        const symbol = decodeURIComponent(url.pathname.split('/')[2] || 'BTC-USD').replace(
          '-USD',
          '',
        )
        const price = makeBars(symbol, '1d', 2, now)[1].close
        await fulfillJson(route, {
          [`${symbol}-USD`]: {
            stats_24hour: { open: String(price * 0.99), last: String(price) },
          },
        })
        return
      }
      await fulfillJson(route, coinbaseBody(requestUrl, now))
      return
    }
    if (url.hostname === 'www.nyse.com') {
      const symbol = (url.searchParams.get('symbol') || 'JPM').toUpperCase()
      await fulfillJson(route, nyseBody(symbol, now))
      return
    }
    if (url.hostname === 'api.kraken.com') {
      await fulfillJson(route, krakenBody(requestUrl, now))
      return
    }
    if (url.hostname === 'api.gold-api.com') {
      const symbol = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || 'XAU')
      await fulfillJson(route, {
        name: symbol,
        price: basePrice(symbol),
        updatedAt: new Date(now).toISOString(),
      })
      return
    }
    if (url.hostname === 'open.er-api.com') {
      await fulfillJson(route, {
        result: 'success',
        base_code: 'USD',
        time_last_update_unix: Math.floor(now / 1000),
        rates: { USD: 1, EUR: 0.92, GBP: 0.79, JPY: 150.2, CHF: 0.88, CAD: 1.36 },
      })
      return
    }
    await route.continue()
  })

  await page.routeWebSocket(/ws-feed\.exchange\.coinbase\.com/, (socket) => {
    socket.onMessage((message) => {
      let payload
      try {
        payload = JSON.parse(String(message))
      } catch {
        return
      }
      if (payload?.type !== 'subscribe' || !Array.isArray(payload.product_ids)) return
      for (const product of payload.product_ids) {
        const symbol = String(product).split('-')[0]
        socket.send(
          JSON.stringify({
            type: 'ticker',
            product_id: product,
            price: String(basePrice(symbol)),
            open_24h: String(basePrice(symbol) * 0.99),
          }),
        )
      }
    })
  })
}
