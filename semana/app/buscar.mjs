// Lê o Basecamp e monta a Semana para o app do Mac, com as mesmas funções do
// mod (dados.mjs sai do hooks/dados.ts na hora de instalar). A agenda chega
// pronta do app, que a lê do Calendário do Mac, pela entrada padrão.
//
//   node buscar.mjs --deslocamento 0 < agenda.json > semana.json
//
// A entrada é { events: [...] } no formato do Google Calendar, ou { aviso: "..." }
// quando a agenda não pôde ser lida. O que se guarda entre leituras fica em
// ~/Library/Application Support/Semana/store.json.
import { spawn } from 'node:child_process'
import { mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import {
  comoConclusoes,
  comentariosPorConversa,
  comoConversas,
  comoCriadores,
  contaDoBasecamp,
  conversasDaSemana,
  dataLocal,
  escoposDoBasecamp,
  EVENTOS_NA_PRIMEIRA_LEITURA,
  EVENTOS_POR_LEITURA,
  FILTRO_DA_LINHA_DO_TEMPO,
  FILTRO_DO_CRIADOR,
  filtroDaConversa,
  juntarGuardados,
  lerConclusoes,
  lerConversa,
  lerCriador,
  montarSemana,
  normalizarEventos,
  normalizarTarefas,
  normalizarUpNext,
  pessoaDoBasecamp,
  precisaAbrir,
  precisaDoHistorico,
  primeiroNome,
  SEMANAS_DO_RITMO,
  SEMANAS_PARA_FRENTE,
  semanaDeColaboracao,
  sgidDoBasecamp,
  tarefasDoTotal,
} from './web/dados.mjs'

const HOME = homedir()
const PASTA = join(HOME, 'Library', 'Application Support', 'Semana')
const ARQUIVO = join(PASTA, 'store.json')

// ---------------------------------------------------------------------------
// O que fica guardado entre leituras

let guardado = {}
let gravacao = Promise.resolve()

/**
 * Na primeira vez, aproveita o que o mod já leu no Claude Code: assim o app
 * não refaz a leitura longa do histórico do Basecamp.
 */
async function doMod() {
  const pasta = join(HOME, '.claude', 'plugins', 'store')
  const nomes = (await readdir(pasta).catch(() => [])).filter(n => n.startsWith('semana_') && n.endsWith('.json'))
  let melhor = null
  for (const nome of nomes) {
    const caminho = join(pasta, nome)
    const quando = (await stat(caminho).catch(() => null))?.mtimeMs ?? 0
    if (melhor === null || quando > melhor.quando) melhor = { caminho, quando }
  }
  if (melhor === null) return {}
  try {
    const mod = JSON.parse(await readFile(melhor.caminho, 'utf8'))
    const copia = {}
    for (const chave of ['conclusoes', 'criadores', 'conversas']) if (mod[chave] !== undefined) copia[chave] = mod[chave]
    return copia
  } catch {
    return {}
  }
}

async function abrirGuardado() {
  await mkdir(PASTA, { recursive: true })
  try {
    guardado = JSON.parse(await readFile(ARQUIVO, 'utf8'))
  } catch {
    guardado = await doMod()
  }
}

const pegar = chave => guardado[chave]

/** Grava uma chave. As gravações vão uma de cada vez, e o arquivo nunca fica pela metade. */
function guardar(chave, valor) {
  guardado[chave] = valor
  gravacao = gravacao.then(async () => {
    const temporario = `${ARQUIVO}.${process.pid}.tmp`
    await writeFile(temporario, JSON.stringify(guardado), { mode: 0o600 })
    await rename(temporario, ARQUIVO)
  })
  return gravacao
}

// ---------------------------------------------------------------------------
// Rodar a CLI do Basecamp

/** Roda um comando. Rejeita só quando ele nem inicia (CLI não instalada). */
function rodarComando(argv, { timeoutMs }) {
  return new Promise((resolve, reject) => {
    const [bin, ...args] = argv
    const filho = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    filho.stdout.setEncoding('utf8').on('data', parte => (stdout += parte))
    filho.stderr.setEncoding('utf8').on('data', parte => (stderr += parte))
    const relogio = setTimeout(() => filho.kill('SIGKILL'), timeoutMs)
    filho.on('error', erro => {
      clearTimeout(relogio)
      reject(erro)
    })
    filho.on('close', codigo => {
      clearTimeout(relogio)
      resolve({ exitCode: codigo ?? 1, stdout, stderr })
    })
  })
}

const dormir = ms => new Promise(resolve => setTimeout(resolve, ms))

/** Quanto esperar antes de cada nova tentativa de ler a linha do tempo. */
const ESPERAS_DA_LINHA_DO_TEMPO = [2_000, 5_000]

/** Uma leitura da linha do tempo. Com --agent a CLI escreve o erro na saída normal: só vale uma lista. */
function lerLinhaDoTempo(bin, limite) {
  const argv = [bin, 'timeline', 'me', '--limit', String(limite), '--agent', '--jq', FILTRO_DA_LINHA_DO_TEMPO]
  const resumo = texto => texto.trim().split('\n')[0]?.slice(0, 120) ?? ''
  return rodarComando(argv, { timeoutMs: 60_000 }).then(
    r => {
      let dados = null
      try {
        dados = JSON.parse(r.stdout)
      } catch {}
      if (r.exitCode === 0 && Array.isArray(dados)) return { eventos: dados }
      const erro = dados?.error
      return { motivo: (typeof erro === 'string' ? resumo(erro) : '') || resumo(r.stderr) || resumo(r.stdout) || `saiu com código ${r.exitCode}` }
    },
    erro => ({ motivo: resumo(erro instanceof Error ? erro.message : String(erro)) }),
  )
}

const AVISO_BASECAMP_AUSENTE =
  'Não achei a CLI do Basecamp. Instale o plugin basecamp@37signals e rode basecamp auth login.'
const AVISO_BASECAMP_SEM_LOGIN = 'Não consegui ler o Basecamp. Rode basecamp auth login e tente de novo.'

/** Pendentes, concluídas, Up next, linha do tempo e quem está logado, tudo de uma vez. */
async function buscarTarefas(limite, escopos) {
  const caminhos = ['basecamp', join(HOME, '.local', 'bin', 'basecamp'), '/opt/homebrew/bin/basecamp']

  let achouCli = false
  const rodar = argv =>
    rodarComando(argv, { timeoutMs: 60_000 })
      .then(r => {
        achouCli = true
        return r.exitCode === 0 ? JSON.parse(r.stdout) : null
      })
      .catch(() => null)

  for (const bin of caminhos) {
    const [eu, pessoa, concluidas, upNext, linhaDoTempo, ...pendentes] = await Promise.all([
      rodar([bin, 'me', '--json']),
      rodar([bin, 'people', 'show', 'me', '--json']),
      rodar([bin, 'assignments', 'completed', '--json']),
      rodar([bin, 'assignments', 'list', '--json']),
      lerLinhaDoTempo(bin, limite),
      ...escopos.map(escopo => rodar([bin, 'assignments', 'due', escopo, '--json'])),
    ])
    if (!pendentes.some(r => r !== null)) continue
    let linha = linhaDoTempo
    for (const espera of ESPERAS_DA_LINHA_DO_TEMPO) {
      if ('eventos' in linha) break
      await dormir(espera)
      linha = await lerLinhaDoTempo(bin, limite)
    }
    return { pendentes, concluidas, upNext, linhaDoTempo: linha, eu, pessoa, bin }
  }
  throw new Error(achouCli ? AVISO_BASECAMP_SEM_LOGIN : AVISO_BASECAMP_AUSENTE)
}

/** Quantos `basecamp show` rodam ao mesmo tempo. */
const LEITURAS_SIMULTANEAS = 8

const CRIADORES = { chave: 'criadores', filtro: FILTRO_DO_CRIADOR, ler: lerCriador, como: comoCriadores }

const aberturaDasConversas = (eu, sgid, meus) => ({
  chave: 'conversas',
  opcoes: ['--comments'],
  filtro: filtroDaConversa(sgid),
  ler: (resposta, id) => lerConversa(resposta, eu, meus[String(id)] ?? []),
  como: comoConversas,
  precisa: (salva, id) => precisaAbrir(salva, meus[String(id)] ?? []),
})

/** Abre cada item com `basecamp show` e guarda o que leu, por id. */
async function abrirCadaUm(bin, ids, a) {
  const salvos = a.como(pegar(a.chave))
  const precisa = a.precisa ?? (salvo => salvo === undefined)
  const faltam = [...new Set(ids)].filter(id => precisa(salvos[String(id)], id))
  if (faltam.length === 0) return salvos

  const novos = {}
  let proximo = 0
  const ler = async () => {
    while (proximo < faltam.length) {
      const id = faltam[proximo++]
      const lido = await rodarComando([bin, 'show', String(id), ...(a.opcoes ?? []), '--jq', a.filtro], { timeoutMs: 20_000 })
        .then(r => (r.exitCode === 0 ? a.ler(JSON.parse(r.stdout), id) : null))
        .catch(() => null)
      if (lido !== null) novos[String(id)] = lido
    }
  }
  await Promise.all(Array.from({ length: Math.min(LEITURAS_SIMULTANEAS, faltam.length) }, ler))

  const todos = juntarGuardados(salvos, novos)
  if (Object.keys(novos).length > 0) await guardar(a.chave, todos)
  return todos
}

// ---------------------------------------------------------------------------
// A semana

async function carregarSemana(semanas, agenda) {
  const agoraMs = Date.now()
  const hoje = dataLocal(agoraMs)
  const avisos = []
  if (typeof agenda?.aviso === 'string') avisos.push(agenda.aviso)

  const salvas = comoConclusoes(pegar('conclusoes'))
  const limite = precisaDoHistorico(salvas, hoje) ? EVENTOS_NA_PRIMEIRA_LEITURA : EVENTOS_POR_LEITURA

  const tarefas = await buscarTarefas(limite, escoposDoBasecamp(semanas)).catch(erro => {
    avisos.push(erro instanceof Error ? erro.message : AVISO_BASECAMP_SEM_LOGIN)
    return { pendentes: [], concluidas: null, upNext: null, linhaDoTempo: { motivo: '' }, eu: null, pessoa: null, bin: null }
  })

  let conclusoes
  const linha = tarefas.linhaDoTempo
  if ('eventos' in linha) {
    conclusoes = lerConclusoes(salvas, linha.eventos, limite, hoje)
    await guardar('conclusoes', conclusoes)
  } else if (tarefas.bin !== null) {
    conclusoes = salvas
    avisos.push(
      salvas === undefined
        ? `Não consegui ler a linha do tempo do Basecamp (${linha.motivo}); as concluídas contam pela data de vencimento.`
        : `Não consegui atualizar a linha do tempo do Basecamp (${linha.motivo}); as concluídas mais recentes entram na próxima atualização.`,
    )
  }

  const entrada = {
    agoraMs,
    deslocamento: semanas,
    eventos: normalizarEventos(agenda),
    tarefas: normalizarTarefas(tarefas.pendentes),
    concluidas: normalizarTarefas([tarefas.concluidas]),
    conclusoes,
    upNext: normalizarUpNext(tarefas.upNext),
    avisos,
    contaBasecamp: contaDoBasecamp(tarefas.pendentes),
    nome: primeiroNome(tarefas.eu),
    eu: pessoaDoBasecamp(tarefas.pessoa),
  }
  if (tarefas.bin === null) return montarSemana(entrada)
  const ids = tarefasDoTotal(montarSemana(entrada)).map(t => t.tarefa.id)
  const criadores = await abrirCadaUm(tarefas.bin, ids, CRIADORES)
  const sgid = sgidDoBasecamp(tarefas.pessoa)
  const comentarios = conclusoes?.comentarios
  const domingoDaColaboracao = conclusoes === undefined ? null : semanaDeColaboracao(hoje, semanas, conclusoes.cobertura)
  if (entrada.eu === null || sgid === null || comentarios === undefined || domingoDaColaboracao === null) {
    return montarSemana({ ...entrada, criadores })
  }
  const abertura = aberturaDasConversas(entrada.eu, sgid, comentariosPorConversa(comentarios))
  const lidas = await abrirCadaUm(tarefas.bin, conversasDaSemana(comentarios, domingoDaColaboracao), abertura)
  return montarSemana({ ...entrada, criadores, conversas: lidas })
}

async function lerEntrada() {
  if (process.stdin.isTTY) return null
  let texto = ''
  for await (const parte of process.stdin.setEncoding('utf8')) texto += parte
  if (texto.trim() === '') return null
  return JSON.parse(texto)
}

async function principal() {
  const i = process.argv.indexOf('--deslocamento')
  const semanas = i === -1 ? 0 : Number(process.argv[i + 1])
  if (!Number.isInteger(semanas) || semanas < -SEMANAS_DO_RITMO || semanas > SEMANAS_PARA_FRENTE) {
    throw new Error(`Semana fora do alcance: dá para ver até ${SEMANAS_DO_RITMO} para trás e ${SEMANAS_PARA_FRENTE} para frente.`)
  }
  await abrirGuardado()
  const agenda = await lerEntrada()
  const semana = await carregarSemana(semanas, agenda)
  await gravacao
  process.stdout.write(JSON.stringify(semana))
}

principal().catch(erro => {
  process.stderr.write(`${erro instanceof Error ? erro.message : String(erro)}\n`)
  process.exit(1)
})
