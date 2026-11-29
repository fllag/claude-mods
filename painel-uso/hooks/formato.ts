import type { Cota, LeituraCache, Ttl } from '../types'

// Paleta da Hospedin: verde-água, amarelo e coral marcam a gravidade,
// ciano é o cache, roxo é a marca nos títulos.
export const COR = {
  ok: '#32BBAA',
  atencao: '#FBDE64',
  critico: '#F06672',
  cache: '#45C3D5',
  marca: '#765AA6',
  trilho: 'subtle',
} as const

const MINUTO = 60_000
const HORA = 60 * MINUTO
const DIA = 24 * HORA

export function gravidade(pct: number): string {
  if (pct >= 85) return COR.critico
  if (pct >= 60) return COR.atencao
  return COR.ok
}

export function decimal(n: number): string {
  return n.toFixed(1).replace('.', ',').replace(/,0$/, '')
}

export function tokens(n: number): string {
  if (n < 1000) return String(Math.round(n))
  if (n < 1_000_000) return `${Math.round(n / 1000)} mil`
  return `${decimal(n / 1_000_000)} mi`
}

export function duracao(ms: number): string {
  if (ms < MINUTO) return `${Math.max(0, Math.round(ms / 1000))}s`
  if (ms < HORA) return `${Math.floor(ms / MINUTO)} min`
  if (ms < DIA) {
    const h = Math.floor(ms / HORA)
    const m = Math.floor((ms % HORA) / MINUTO)
    return `${h}h${String(m).padStart(2, '0')}`
  }
  const d = Math.floor(ms / DIA)
  const h = Math.floor((ms % DIA) / HORA)
  return h === 0 ? `${d}d` : `${d}d ${h}h`
}

export function relogio(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mmss = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return h > 0 ? `${h}:${mmss}` : mmss
}

export function dolar(usd: number): string {
  return `US$ ${usd.toFixed(2).replace('.', ',')}`
}

export function rotuloCota(kind: string, longo = false): string {
  if (kind === 'five_hour') return longo ? 'Janela de 5 horas' : 'Cota 5h'
  if (kind === 'seven_day') return longo ? 'Janela de 7 dias' : 'Semana'
  if (kind === 'spend_limit') return longo ? 'Limite de gasto' : 'Gasto'
  return kind
}

export function renovaEm(cota: Cota, agora: number): number | undefined {
  if (cota.resetsAt === undefined) return undefined
  const em = Date.parse(cota.resetsAt)
  return Number.isNaN(em) ? undefined : em - agora
}

// Ordem fixa: 5 horas, semana, o resto.
export function ordenarCotas(cotas: readonly Cota[]): Cota[] {
  const peso = (k: string) => (k === 'five_hour' ? 0 : k === 'seven_day' ? 1 : 2)
  return [...cotas].sort((a, b) => peso(a.kind) - peso(b.kind))
}

// Assinatura com 1 hora de cache; no uso extra (cota acima de 100%) cai para 5 minutos.
export function ttlEmMs(ttl: Ttl, cotas: readonly Cota[]): number {
  if (ttl === '1h') return HORA
  if (ttl === '5m') return 5 * MINUTO
  return cotas.some(c => c.percentUsed >= 100) ? 5 * MINUTO : HORA
}

export type EstadoCache = {
  restante: number
  fracao: number
  cor: string
  quente: boolean
  aproveitado?: number
}

export function estadoCache(leitura: LeituraCache, ttlMs: number, agora: number): EstadoCache {
  const restante = leitura.em + ttlMs - agora
  const fracao = Math.min(1, Math.max(0, restante / ttlMs))
  const entrada = leitura.lido + leitura.gravado + leitura.semCache
  const aproveitado = entrada > 0 ? Math.round((leitura.lido / entrada) * 100) : undefined
  const cor =
    restante <= 0 ? COR.trilho : fracao <= 0.1 ? COR.critico : fracao <= 0.25 ? COR.atencao : COR.cache
  return { restante, fracao, cor, quente: restante > 0, aproveitado }
}

// Quantas células da barra ficam cheias para um percentual de 0 a 100.
export function celulas(pct: number, largura: number): number {
  const cheio = Math.round((Math.min(100, Math.max(0, pct)) / 100) * largura)
  return pct > 0 && cheio === 0 ? 1 : cheio
}
