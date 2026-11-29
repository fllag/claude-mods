// Converte o dados.ts e o painel.ts do mod em JavaScript puro, para o app usar
// o mesmo código do painel. Só tira os tipos, sem mudar mais nada.
//
//   node gerar.mjs <pasta hooks do mod> <pasta de saída>
import { readFile, writeFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { join } from 'node:path'

const [origem, destino] = process.argv.slice(2)
if (!origem || !destino) {
  console.error('Uso: node gerar.mjs <pasta hooks> <pasta de saída>')
  process.exit(1)
}

for (const nome of ['dados', 'painel']) {
  const ts = await readFile(join(origem, `${nome}.ts`), 'utf8')
  const js = stripTypeScriptTypes(ts, { mode: 'strip' }).replace(/from '\.\/dados'/g, "from './dados.mjs'")
  await writeFile(join(destino, `${nome}.mjs`), js)
}
