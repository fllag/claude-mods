import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, SessionMeasureInput } from 'claude-code'

const T0 = Date.parse('2026-10-16T22:00:00Z')
const MIN = 60_000

const MEDICAO: SessionMeasureInput = {
  context: { tokens: 310_000, window: 1_000_000, percent: 31 },
  rateLimits: [
    { kind: 'seven_day', percentUsed: 12, resetsAt: new Date(T0 + 3 * 24 * 60 * MIN).toISOString() },
    { kind: 'five_hour', percentUsed: 47.5, resetsAt: new Date(T0 + 134 * MIN).toISOString() },
  ],
  cost: { usd: 4.12 },
  changed: ['context', 'rateLimits', 'cost'],
}

const BANDA = {
  plugin: 'painel-uso',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 150,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const PAINEL = {
  plugin: 'painel-uso',
  component: 'Pane',
  requestId: 'painel-uso',
  props: {
    title: 'Uso da sessão',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

// O mundo debaixo do mod: o eco do measure, o breakdown e o pedido ao modelo.
function fundo(on: On) {
  on('session.measure', (_$, e) => ({ changed: [...e.changed] }))
  on('session.usage', () => ({
    value: {
    startedAt: T0,
    context: {
      tokens: 310_000,
      window: 1_000_000,
      percent: 31,
      breakdown: {
        categories: [
          { name: 'Messages', tokens: 250_000, color: 'promptBorder', isDeferred: false, kind: 'used' as const },
          { name: 'System tools', tokens: 20_000, color: 'inactive', isDeferred: false, kind: 'used' as const },
          { name: 'Free space', tokens: 600_000, color: 'inactive', isDeferred: false, kind: 'free' as const },
        ],
        totalTokens: 270_000,
        maxTokens: 1_000_000,
        rawMaxTokens: 1_000_000,
        autocompactSource: 'model-default' as const,
        percentage: 27,
        gridRows: [],
        model: 'claude-opus-5-5',
        memoryFiles: [],
        mcpTools: [],
        agents: [],
        autoCompactThreshold: 920_000,
        isAutoCompactEnabled: true,
        apiUsage: null,
      },
    },
    rateLimits: [],
    },
  }))
  on('turn.step', async function* (_$, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'ok',
      toolUses: [],
      stopReason: 'end_turn' as const,
      usage: {
        input_tokens: 2_000,
        output_tokens: 500,
        cache_read_input_tokens: 290_000,
        cache_creation_input_tokens: 18_000,
        model: 'claude-opus-5-5',
      },
    }
  })
}

async function umPedido($: Engine) {
  const passo = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 3 })
  for await (const _ of passo) {
    // só consome
  }
  return passo.result
}

test('a faixa mostra cota, contexto e cache com o tempo correndo', async ($, on) => {
  const relogioFalso = mock.clock(on, { now: T0 })
  fundo(on)

  await $.session.measure(MEDICAO)
  await umPedido($)
  await relogioFalso.advance(12 * MIN)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BANDA, surface })
    expect(await ui.find({ type: 'Text', text: 'Cota 5h' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '48%' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '↻ 2h02' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Semana' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '31%' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '48:00' })).toBeDefined()
    await ui.unmount()
  }
})

test('o painel detalha as três medidas e o custo', async ($, on) => {
  const relogioFalso = mock.clock(on, { now: T0 })
  fundo(on)

  await $.session.measure(MEDICAO)
  await umPedido($)
  await relogioFalso.advance(5 * MIN)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PAINEL, surface })
    expect(await ui.find({ type: 'Text', text: 'COTA DO PLANO' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Janela de 5 horas' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '47,5%' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /compacta sozinho perto de 920 mil/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Messages' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '55:00 até esfriar' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /94% lido do cache/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'US$ 4,12' })).toBeDefined()
    await ui.unmount()
  }
})

test('com TTL de 5 minutos o cache esfria e o painel avisa', async ($, on) => {
  const relogioFalso = mock.clock(on, { now: T0 })
  fundo(on)

  await $.session.measure(MEDICAO)
  await umPedido($)
  await $.command.run({
    command: 'uso',
    args: 'ttl 5m',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 150 },
  })
  await relogioFalso.advance(12 * MIN)

  const ui = await $.ui.mount({ ...PAINEL, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: 'Frio há 7 min' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /regrava cerca de 310 mil tokens/ })).toBeDefined()
  await ui.unmount()

  const banda = await $.ui.mount({ ...BANDA, surface: 'terminal' })
  expect(await banda.find({ type: 'Text', text: 'frio' })).toBeDefined()
  await banda.unmount()
})
