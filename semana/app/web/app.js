// A página do app: desenha a Semana que o app manda, com o mesmo painel.mjs
// do mod, e redesenha quando a janela muda de largura. Os botões só pedem;
// quem lê a agenda e o Basecamp é o app.
import { desenharSemana, resumoEmTexto, tituloDaSemana } from './painel.mjs'

const SEMANAS_PARA_TRAS = 4
const SEMANAS_PARA_FRENTE = 52

const $ = id => document.getElementById(id)
const painel = $('painel')
const falha = $('falha')

let semana = null
let deslocamento = 0
let ultimaLargura = 0

const pedir = mensagem => window.webkit?.messageHandlers?.semana?.postMessage(mensagem)

function desenhar() {
  if (semana === null) return
  const largura = Math.min(560, document.documentElement.clientWidth - 24)
  ultimaLargura = document.documentElement.clientWidth
  const { svg } = desenharSemana(semana, { largura, titulo: tituloDaSemana(semana.nome) })
  painel.innerHTML = svg
  painel.firstElementChild?.setAttribute('aria-label', resumoEmTexto(semana))
  const conta = semana.contaBasecamp
  $('basecamp').hidden = !conta
}

function botoes() {
  $('anterior').disabled = deslocamento <= -SEMANAS_PARA_TRAS
  $('proxima').disabled = deslocamento >= SEMANAS_PARA_FRENTE
  $('hoje').classList.toggle('atual', deslocamento === 0)
}

// O que o app chama.
window.mostrar = nova => {
  semana = nova
  falha.classList.remove('visivel')
  desenhar()
}

window.estado = ({ deslocamento: d, lendo }) => {
  deslocamento = d
  document.body.classList.toggle('lendo', lendo)
  $('atualizar').title = lendo ? 'Atualizando…' : 'Atualizar (⌘R)'
  botoes()
}

/** Uma semana que ainda não tem leitura: limpa o painel até a leitura chegar. */
window.esperar = () => {
  semana = null
  painel.innerHTML = '<div class="recado">Lendo sua agenda e o Basecamp…</div>'
}

window.falhou = texto => {
  falha.textContent = texto
  falha.classList.add('visivel')
  if (semana === null) painel.innerHTML = ''
}

$('anterior').onclick = () => pedir({ acao: 'semana', valor: deslocamento - 1 })
$('proxima').onclick = () => pedir({ acao: 'semana', valor: deslocamento + 1 })
$('hoje').onclick = () => pedir({ acao: 'semana', valor: 0 })
$('atualizar').onclick = () => pedir({ acao: 'atualizar' })
$('agenda').onclick = () => pedir({ acao: 'abrir', url: 'https://calendar.google.com/calendar/r/week' })
$('basecamp').onclick = () => {
  if (semana?.contaBasecamp) pedir({ acao: 'abrir', url: `https://app.basecamp.com/${semana.contaBasecamp}/my/assignments` })
}

let espera = null
window.addEventListener('resize', () => {
  clearTimeout(espera)
  espera = setTimeout(() => {
    if (document.documentElement.clientWidth !== ultimaLargura) desenhar()
  }, 120)
})

botoes()
pedir({ acao: 'pronto' })
