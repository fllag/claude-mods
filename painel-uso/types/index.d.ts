export type Cota = { kind: string; percentUsed: number; resetsAt?: string }

export type Retrato = {
  medidoEm: number
  contextoTokens?: number
  contextoJanela: number
  contextoPercent?: number
  cotas: Cota[]
  custoUsd?: number
}

export type LeituraCache = {
  em: number
  lido: number
  gravado: number
  semCache: number
  modelo: string
}

export type Categoria = { nome: string; tokens: number }

export type Detalhe = {
  categorias: Categoria[]
  compactaEm?: number
  limite: number
}

export type Ttl = 'auto' | '1h' | '5m'

declare module 'claude-code' {
  interface PluginState {
    'painel-uso': {
      retrato: Retrato | null
      cache: LeituraCache | null
      detalhe: Detalhe | null
      ttl: Ttl
      bandaOculta: boolean
    }
  }
}
