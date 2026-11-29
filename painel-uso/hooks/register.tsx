import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, SessionContextUsage, SessionCost, SessionRateLimit } from 'claude-code'

import type { Detalhe, LeituraCache, Retrato, Ttl } from '../types'
import {
  COR,
  celulas,
  decimal,
  dolar,
  duracao,
  estadoCache,
  gravidade,
  ordenarCotas,
  relogio,
  renovaEm,
  rotuloCota,
  tokens,
  ttlEmMs,
} from './formato'

const PAINEL = 'painel-uso'
const AVISO_CACHE_MS = 5 * 60_000

const retrato = atom({ plugin: 'painel-uso', key: 'retrato' } as const, null)
const cache = atom({ plugin: 'painel-uso', key: 'cache' } as const, null)
const detalhe = atom({ plugin: 'painel-uso', key: 'detalhe' } as const, null)
const ttl = atom({ plugin: 'painel-uso', key: 'ttl' } as const, 'auto')
const bandaOculta = atom({ plugin: 'painel-uso', key: 'bandaOculta' } as const, false)

type Medicao = { context: SessionContextUsage; rateLimits: readonly SessionRateLimit[]; cost?: SessionCost }

function montarRetrato(u: Medicao, agora: number): Retrato {
  return {
    medidoEm: agora,
    contextoTokens: u.context.tokens,
    contextoJanela: u.context.window,
    contextoPercent: u.context.percent,
    cotas: u.rateLimits.map(c => ({ kind: c.kind, percentUsed: c.percentUsed, resetsAt: c.resetsAt })),
    custoUsd: u.cost?.usd,
  }
}

async function medirDetalhe($: EngineInterface): Promise<void> {
  const u = await $.session.usage({ breakdown: 'summary' })
  const b = u.context.breakdown
  if (b === undefined) return
  const novo: Detalhe = {
    categorias: b.categories
      .filter(c => c.kind === 'used' && c.tokens > 0)
      .sort((x, y) => y.tokens - x.tokens)
      .slice(0, 5)
      .map(c => ({ nome: c.name, tokens: c.tokens })),
    compactaEm: b.isAutoCompactEnabled ? b.autoCompactThreshold : undefined,
    limite: b.rawMaxTokens,
  }
  await update($, detalhe, () => novo)
}

function avisarLimites($: EngineInterface, antes: Retrato | null, agora: Retrato): void {
  for (const cota of agora.cotas) {
    const anterior = antes?.cotas.find(c => c.kind === cota.kind)?.percentUsed ?? 0
    for (const limite of [80, 95]) {
      if (anterior < limite && cota.percentUsed >= limite) {
        const falta = renovaEm(cota, agora.medidoEm)
        const quando = falta !== undefined ? `, renova em ${duracao(falta)}` : ''
        $.ui.toast(`${rotuloCota(cota.kind, true)} em ${decimal(cota.percentUsed)}%${quando}.`)
      }
    }
  }
  const ctxAntes = antes?.contextoPercent ?? 0
  const ctxAgora = agora.contextoPercent ?? 0
  if (ctxAntes < 80 && ctxAgora >= 80) {
    $.ui.toast(`Contexto em ${ctxAgora}%. Está perto de compactar sozinho.`)
  }
}

// Último cache já avisado, para o aviso de 5 minutos sair uma vez só.
let avisadoPara = -1

async function vigiarCache($: EngineInterface): Promise<void> {
  const leitura = await read($, cache)
  if (leitura === null || leitura.em === avisadoPara) return
  const ret = await read($, retrato)
  const ttlMs = ttlEmMs(await read($, ttl), ret?.cotas ?? [])
  if (ttlMs <= AVISO_CACHE_MS) return
  const restante = leitura.em + ttlMs - (await $.clock.now())
  if (restante > 0 && restante <= AVISO_CACHE_MS) {
    avisadoPara = leitura.em
    const peso =
      ret?.contextoTokens !== undefined
        ? ` Depois disso, a próxima mensagem regrava ${tokens(ret.contextoTokens)} tokens.`
        : ''
    $.ui.toast(`O cache esfria em ${duracao(restante)}.${peso}`, { timeoutMs: 8000 })
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'uso',
      description: 'Abre ou fecha o painel de cota, contexto e cache',
      argumentHint: '[banda | ttl 1h|5m|auto]',
      immediate: true,
    })
    const u = await $.session.usage()
    const agora = await $.clock.now()
    await update($, retrato, anterior => anterior ?? montarRetrato(u, agora))
    $.clock.after(0, () => void medirDetalhe($))
    $.clock.every(1000, () => {
      $.ui.invalidate('ui.render')
      void vigiarCache($)
    })

    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const antes = await read($, retrato)
    const agora = montarRetrato(e, await $.clock.now())
    await update($, retrato, () => agora)
    avisarLimites($, antes, agora)
    if (e.changed.includes('context')) {
      await medirDetalhe($).catch(() => undefined)
    }

    return next(e)
  })

  // Cada pedido ao modelo na conversa principal renova o cache do prompt.
  on('turn.step', async function* ($, e, next) {
    const inicio = await $.clock.now()
    const resposta = yield* next(e)
    if (e.agentId === undefined && resposta.usage !== null) {
      const u = resposta.usage
      const leitura: LeituraCache = {
        em: inicio,
        lido: u.cache_read_input_tokens,
        gravado: u.cache_creation_input_tokens,
        semCache: u.input_tokens,
        modelo: u.model,
      }
      await update($, cache, () => leitura)
    }

    return resposta
  })

  on('command.run', { command: 'uso' }, async ($, e) => {
    const [acao = '', valor = ''] = e.args.trim().toLowerCase().split(/\s+/)

    if (acao === 'banda') {
      const oculta = await update($, bandaOculta, v => !v)
      return { text: oculta ? 'Faixa de uso escondida. /uso banda traz de volta.' : 'Faixa de uso de volta.' }
    }

    if (acao === 'ttl') {
      if (valor !== 'auto' && valor !== '1h' && valor !== '5m') {
        return { text: 'TTL do cache: use /uso ttl 1h, /uso ttl 5m ou /uso ttl auto.' }
      }
      const escolhido: Ttl = valor
      await update($, ttl, () => escolhido)
      return { text: `TTL do cache em ${escolhido}.` }
    }

    if (acao !== '') {
      return { text: 'Uso: /uso, /uso banda ou /uso ttl 1h|5m|auto' }
    }

    const abertos = await $.ui.panes()
    if (abertos.some(p => p.id === PAINEL)) {
      await $.ui.close({ id: PAINEL })
      return { text: 'Painel de uso fechado.' }
    }
    await $.ui.open({ id: PAINEL, title: 'Uso da sessão' })
    return { text: 'Painel de uso aberto.' }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (await read($, bandaOculta))) {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)
    const ret = await read($, retrato)
    const leitura = await read($, cache)
    const modoTtl = await read($, ttl)
    const agora = await $.clock.now()
    const colunas = e.props.bodyColumns
    const largura = colunas >= 140 ? 12 : colunas >= 110 ? 8 : 6

    const barra = (pct: number, cor: string) => {
      const cheio = celulas(pct, largura)
      return (
        <Text>
          <Text color={cor}>{'━'.repeat(cheio)}</Text>
          <Text color={COR.trilho}>{'─'.repeat(largura - cheio)}</Text>
        </Text>
      )
    }

    const medidor = (rotulo: string, pct: number, cor: string, valor: string, extra?: string) => (
      <Box gap={1}>
        <Text dimColor>{rotulo}</Text>
        {barra(pct, cor)}
        <Text weight="bold">{valor}</Text>
        {extra !== undefined && <Text dimColor>{extra}</Text>}
      </Box>
    )

    const itens = []
    for (const cota of ordenarCotas(ret?.cotas ?? [])) {
      const falta = renovaEm(cota, agora)
      itens.push(
        medidor(
          rotuloCota(cota.kind),
          cota.percentUsed,
          gravidade(cota.percentUsed),
          `${Math.round(cota.percentUsed)}%`,
          falta !== undefined ? `↻ ${duracao(falta)}` : undefined,
        ),
      )
    }
    if (ret?.contextoPercent !== undefined) {
      const pct = ret.contextoPercent
      const usados = ret.contextoTokens !== undefined ? tokens(ret.contextoTokens) : undefined
      itens.push(medidor('Contexto', pct, gravidade(pct), `${pct}%`, usados))
    }
    if (leitura !== null) {
      const c = estadoCache(leitura, ttlEmMs(modoTtl, ret?.cotas ?? []), agora)
      itens.push(
        c.quente
          ? medidor('Cache', c.fracao * 100, c.cor, relogio(c.restante))
          : medidor('Cache', 0, c.cor, 'frio', `há ${duracao(-c.restante)}`),
      )
    }

    if (itens.length === 0) {
      return (
        <Box>
          <Text dimColor>Uso da sessão: os medidores aparecem com a próxima resposta do modelo. /uso abre o painel.</Text>
        </Box>
      )
    }

    return (
      <Box flexWrap="wrap" columnGap={3}>
        {itens}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const ret = await read($, retrato)
    const leitura = await read($, cache)
    const det = await read($, detalhe)
    const modoTtl = await read($, ttl)
    const agora = await $.clock.now()
    const largura = Math.max(10, e.props.bodyColumns - 2)
    const pulso = Math.floor(agora / 1000) % 2 === 0

    // Barra larga; `marca` é a posição (0 a 100) de um traço de referência.
    const barra = (pct: number, cor: string, marca?: number) => {
      const cheio = celulas(pct, largura)
      const em = marca === undefined ? -1 : Math.min(largura - 1, Math.round((marca / 100) * largura))
      const antes = em < 0 ? largura : em
      const depois = em < 0 ? 0 : largura - em - 1
      const trecho = (de: number, n: number) => (
        <Text>
          <Text color={cor}>{'━'.repeat(Math.max(0, Math.min(n, cheio - de)))}</Text>
          <Text color={COR.trilho}>{'─'.repeat(Math.max(0, n - Math.max(0, cheio - de)))}</Text>
        </Text>
      )
      return (
        <Text>
          {trecho(0, antes)}
          {em >= 0 && <Text color={COR.marca}>┃</Text>}
          {em >= 0 && trecho(em + 1, depois)}
        </Text>
      )
    }

    const linha = (esquerda: string, direita: string, destaque = false) => (
      <Box justifyContent="space-between">
        <Text weight={destaque ? 'bold' : 'regular'}>{esquerda}</Text>
        <Text weight="bold">{direita}</Text>
      </Box>
    )

    const secao = (titulo: string) => (
      <Text color={COR.marca} weight="bold">
        {titulo}
      </Text>
    )

    const cotas = ordenarCotas(ret?.cotas ?? [])
    const blocoCota =
      cotas.length === 0 ? (
        <Text dimColor>Sem leitura da cota ainda. Ela chega com a próxima resposta do modelo.</Text>
      ) : (
        <Box flexDirection="column" gap={1}>
          {cotas.map(cota => {
            const falta = renovaEm(cota, agora)
            return (
              <Box flexDirection="column">
                {linha(rotuloCota(cota.kind, true), `${decimal(cota.percentUsed)}%`)}
                {barra(cota.percentUsed, gravidade(cota.percentUsed))}
                <Text dimColor>{falta !== undefined ? `renova em ${duracao(falta)}` : 'sem data de renovação'}</Text>
              </Box>
            )
          })}
        </Box>
      )

    const pctCtx = ret?.contextoPercent
    const marcaCompacta =
      det?.compactaEm !== undefined && ret !== null && ret.contextoJanela > 0
        ? (det.compactaEm / ret.contextoJanela) * 100
        : undefined
    const blocoContexto =
      ret === null || pctCtx === undefined ? (
        <Text dimColor>Sem leitura do contexto ainda.</Text>
      ) : (
        <Box flexDirection="column">
          {linha(`${tokens(ret.contextoTokens ?? 0)} de ${tokens(ret.contextoJanela)} tokens`, `${pctCtx}%`)}
          {barra(pctCtx, gravidade(pctCtx), marcaCompacta)}
          {det?.compactaEm !== undefined && (
            <Text dimColor>
              <Text color={COR.marca}>┃</Text> compacta sozinho perto de {tokens(det.compactaEm)}
            </Text>
          )}
          {det !== null && det.categorias.length > 0 && (
            <Box flexDirection="column" marginTop={1}>
              {det.categorias.map(c => (
                <Box justifyContent="space-between">
                  <Text dimColor>{c.nome}</Text>
                  <Text dimColor>{tokens(c.tokens)}</Text>
                </Box>
              ))}
            </Box>
          )}
        </Box>
      )

    const ttlMs = ttlEmMs(modoTtl, cotas)
    const rotuloTtl = `TTL ${ttlMs >= 3_600_000 ? '1h' : '5 min'}${modoTtl === 'auto' ? ' (auto)' : ''}`
    let blocoCache
    if (leitura === null) {
      blocoCache = (
        <Box flexDirection="column">
          {linha('Aguardando a primeira resposta', rotuloTtl)}
          <Text dimColor>O tempo começa a contar no próximo pedido ao modelo.</Text>
        </Box>
      )
    } else {
      const c = estadoCache(leitura, ttlMs, agora)
      const aproveitado = c.aproveitado !== undefined ? ` · ${c.aproveitado}% lido do cache` : ''
      blocoCache = c.quente ? (
        <Box flexDirection="column">
          {linha(`${relogio(c.restante)} até esfriar`, rotuloTtl, true)}
          {barra(c.fracao * 100, c.cor)}
          <Text dimColor>
            último pedido há {duracao(agora - leitura.em)}
            {aproveitado}
          </Text>
        </Box>
      ) : (
        <Box flexDirection="column">
          {linha(`Frio há ${duracao(-c.restante)}`, rotuloTtl, true)}
          {barra(0, c.cor)}
          <Text dimColor>
            A próxima mensagem regrava
            {ret?.contextoTokens !== undefined ? ` cerca de ${tokens(ret.contextoTokens)} tokens` : ' o contexto inteiro'}.
          </Text>
        </Box>
      )
    }

    return (
      <Box flexDirection="column" paddingX={1} gap={1}>
        <Box justifyContent="space-between">
          <Text weight="bold">Uso da sessão</Text>
          <Text>
            <Text color={pulso ? COR.ok : COR.trilho}>●</Text>
            <Text dimColor> ao vivo</Text>
          </Text>
        </Box>
        <Box flexDirection="column">
          {secao('COTA DO PLANO')}
          {blocoCota}
        </Box>
        <Box flexDirection="column">
          {secao('JANELA DE CONTEXTO')}
          {blocoContexto}
        </Box>
        <Box flexDirection="column">
          {secao('CACHE DO PROMPT')}
          {blocoCache}
        </Box>
        {ret?.custoUsd !== undefined && (
          <Box justifyContent="space-between">
            {secao('CUSTO DA SESSÃO')}
            <Text weight="bold">{dolar(ret.custoUsd)}</Text>
          </Box>
        )}
        <Text dimColor>/uso fecha · /uso banda · /uso ttl 1h|5m|auto</Text>
      </Box>
    )
  })
}
