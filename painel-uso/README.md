# Painel de uso

A cota do plano, a janela de contexto e o cache do prompt ao vivo, numa faixa acima do prompt e num painel que abre com `/uso`. Serve para saber, antes de mandar a próxima mensagem, quanto da cota já foi, quando ela renova, se a conversa está perto de compactar e se o cache ainda está quente.

É um mod em teste. Leia o [README do catálogo](../README.md) para saber o que isso muda e o que fazer se ele quebrar.

## Instalar

Digite no prompt do Claude Code:

```
/plugin install painel-uso --marketplace fllag/claude-mods
```

Ou, no terminal, se você já adicionou o catálogo:

```bash
claude plugin install painel-uso@hospedin-mods
```

Feche o Claude Code e abra de novo.

## O que aparece

- **Faixa acima do prompt:** uma barra curta para cada medida. A cota de 5 horas e a da semana, com o tempo até renovar; o contexto, com o percentual e os tokens usados; e o cache, com a contagem regressiva até esfriar. A cor diz a gravidade: verde até 60%, amarelo até 85%, coral daí pra cima. Em terminal estreito as barras encurtam.
- **Painel:** `/uso` abre as mesmas medidas em detalhe, e `/uso` de novo fecha.
  - **Cota do plano:** cada janela com o percentual e quando renova.
  - **Janela de contexto:** tokens usados de quantos cabem, um traço roxo onde a conversa compacta sozinha e as cinco partes que mais ocupam espaço.
  - **Cache do prompt:** o tempo até esfriar, há quanto foi o último pedido ao modelo e quanto da entrada veio do cache. Frio, diz quantos tokens a próxima mensagem vai regravar.
  - **Custo da sessão:** em dólar, quando o Claude Code informa.
- **Avisos:** um aviso rápido quando uma cota passa de 80% e de 95%, quando o contexto passa de 80% e 5 minutos antes de o cache esfriar.

Os medidores começam a aparecer com a primeira resposta do modelo na sessão.

## Comandos

| Comando | O que faz |
|---|---|
| `/uso` | Abre ou fecha o painel. |
| `/uso banda` | Esconde ou mostra a faixa acima do prompt. |
| `/uso ttl 1h`, `/uso ttl 5m` ou `/uso ttl auto` | Diz ao mod quanto tempo o cache dura. |

## Sobre o cache

Depois de cada pedido ao modelo, a conversa fica guardada num cache por um tempo. Enquanto ele está quente, a próxima mensagem sai mais rápida e gasta menos cota. Depois que esfria, a próxima mensagem regrava o contexto inteiro.

O mod não lê esse tempo do Claude Code: ele conta a partir do último pedido. Em `auto`, conta 1 hora, e 5 minutos quando alguma cota passa de 100% (uso extra). Se o seu caso for outro, fixe com `/uso ttl`.

## Precisa de

Nada. Não lê nenhum serviço de fora: tudo vem da própria sessão do Claude Code.
