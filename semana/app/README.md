# Canteiro

O app do mod semana para o Mac: o mesmo painel do `/semana`, num app próprio. Fica no Dock, abre na hora e se atualiza sozinho a cada 15 minutos, sem precisar do Claude aberto.

O nome vem do TREE: o canteiro é onde você organiza e cuida do que plantou, e o app faz isso com a sua semana.

## Do que precisa

- macOS 14 ou mais novo.
- Sua conta Google no app Calendário do Mac, em Ajustes do Sistema, Contas de Internet.
- A CLI do Basecamp autenticada, a mesma do mod (`basecamp auth login`).
- Node.js 22.13 ou mais novo (`brew install node`) e as ferramentas de linha de comando do Xcode (`xcode-select --install`).

## Instalar

Da pasta do mod:

```bash
./app/instalar.sh
```

Quem instalou o mod pelo catálogo acha a pasta em `~/.claude/plugins/marketplaces/hospedin-mods/semana`.

O app vai para `~/Applications/Canteiro.app`. Abra, permita o acesso ao Calendário e, com o app aberto, clique com o botão direito no ícone do Dock e escolha Opções, Manter no Dock.

Quando o mod for atualizado, rode o `instalar.sh` de novo para o app pegar o painel novo. O macOS pode pedir o acesso ao Calendário outra vez: o app não tem assinatura de desenvolvedor, então cada instalação conta como um app novo.

O app já se chamou Semana. Quem instalou com esse nome só precisa rodar o `instalar.sh` de novo: ele tira o `Semana.app` e põe o `Canteiro.app` no lugar, com as mesmas agendas e o que já foi lido do Basecamp. Depois, troque o ícone antigo pelo novo no Dock.

## Usar

- **‹** e **›** trocam de semana, até 4 para trás e 52 para frente. **Hoje** volta para a semana de hoje. Atalhos: ⌘[, ⌘] e ⌘T.
- **↻** ou ⌘R atualiza na hora. Aqui os botões funcionam, diferente do painel no app do Claude.
- **Basecamp** e **Agenda** abrem suas tarefas e sua semana no navegador.
- Fechar a janela só a esconde: o app segue atualizando, e o ícone no Dock traz a janela de volta. Para sair, ⌘Q.

## Agendas

Como o mod, o app começa só com a sua agenda principal do Google, a que o Calendário do Mac usa para eventos novos. Para incluir outra, como uma agenda compartilhada do time, marque em Ver, Agendas.

## O que muda em relação ao /semana

- As reuniões vêm do Calendário do Mac, não do conector do claude.ai. Se o Calendário do Mac estiver atrasado na sincronização com o Google, o app também fica.
- O que o app guarda fica em `~/Library/Application Support/Semana` (a pasta manteve o nome antigo do app), separado do mod. Na primeira vez ele copia o que o mod já leu, para não refazer a leitura longa do histórico do Basecamp.
- O app não manda seus dados para lugar nenhum: lê o Calendário do Mac e o Basecamp pela CLI, como o mod.

## Quando dá erro

| O aviso diz | O que fazer |
|---|---|
| Não consegui ler o Calendário do Mac | Em Ajustes do Sistema, Privacidade e Segurança, Calendários, ligue o Canteiro e atualize. O menu Ver, Agendas tem um atalho para essa tela. |
| Não achei sua agenda do Google | Adicione a conta Google em Ajustes do Sistema, Contas de Internet, ou marque uma agenda em Ver, Agendas. |
| Não achei o Node.js | Rode `brew install node` e abra o app de novo. |
| Avisos do Basecamp | São os mesmos do mod. Veja a tabela no [README do mod](../README.md#quando-dá-erro). |

O que aconteceu na última leitura fica em `~/Library/Application Support/Semana/registro.log`.

## Para quem mexe no código

```
app/
  Canteiro.swift # a janela, o Calendário do Mac e os menus
  buscar.mjs     # lê o Basecamp e monta a Semana com o dados.ts do mod
  web/           # a página, que desenha o painel com o painel.ts do mod
  gerar.mjs      # tira os tipos do dados.ts e do painel.ts na instalação
  icone.swift    # desenha o ícone
  hospedin.png   # o símbolo oficial da Hospedin, em branco, que vai no ícone
  instalar.sh    # monta o Canteiro.app e instala
```

O app não tem cópia do painel: o `instalar.sh` converte o `hooks/dados.ts` e o `hooks/painel.ts` na hora. Mudou o painel, reinstale o app. O `buscar.mjs` repete a busca do `register.tsx` sem o `$` do Claude Code, então uma mudança na busca do mod precisa ir para lá também.
