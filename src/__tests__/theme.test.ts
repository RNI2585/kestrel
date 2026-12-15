import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const css = readFileSync(new URL('../nexus-theme.css', import.meta.url), 'utf8')

describe('Nexus theme tokens', () => {
  it('defines every custom property it reads', () => {
    const used = new Set([...css.matchAll(/var\((--[a-zA-Z0-9_-]+)/g)].map((match) => match[1]))
    const defined = new Set([...css.matchAll(/(--[a-zA-Z0-9_-]+)\s*:/g)].map((match) => match[1]))
    expect([...used].filter((name) => !defined.has(name))).toEqual([])
  })
})
