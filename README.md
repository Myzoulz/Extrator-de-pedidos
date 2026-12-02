# Extrator de pedidos com LLM

O usuário cola uma mensagem de pedido em texto livre (ex.: *"2 x-burger, rua das Flores 123 apto 4, pago no pix, obs: sem cebola"*) e recebe os dados estruturados em um **formulário editável**: cliente, telefone, endereço, itens (nome + quantidade + observação), forma de pagamento, troco e observações gerais.

A extração é feita com **tool use forçado**: o modelo sempre chama uma única ferramenta `registrar_pedido` cujo *input* é o **schema Zod** do pedido (`schemas/pedido.ts` — fonte única da verdade). A saída é revalidada pelo mesmo schema antes de chegar ao cliente; se for inválida, a API responde `422`.

## Provedores

Dá para usar **Google Gemini (grátis)** ou **Anthropic**, escolhido por `LLM_PROVIDER` no `.env.local`. Quando a variável está ausente, o app usa Gemini. O schema Zod é convertido no formato de cada um automaticamente:

- **Gemini** (`@google/genai`): `parametersJsonSchema` no formato OpenAPI 3.0 + `toolConfig.functionCallingConfig.mode = ANY` com `allowedFunctionNames: ["registrar_pedido"]`.
- **Anthropic** (`@anthropic-ai/sdk`): `tools` + `tool_choice: { type: "tool", name: "registrar_pedido" }`.

## Stack

- Next.js (App Router, TypeScript) + Tailwind v4
- `zod` (v4), `@google/genai`, `@anthropic-ai/sdk`, `vitest`
- Chaves em `.env.local`, usadas **só no servidor**

## Como rodar

```bash
npm install
```

1. Copie `.env.local.example` para `.env.local`.
2. Escolha o provedor e cole a chave:

   **Gemini (grátis, sem cartão):**
   - Crie a chave em https://aistudio.google.com/apikey (login Google).
   - No `.env.local`: `LLM_PROVIDER=gemini` e `GEMINI_API_KEY=...`

   **Anthropic (paga):**
   - Crie a chave em https://console.anthropic.com/settings/keys.
   - No `.env.local`: `LLM_PROVIDER=anthropic` e `ANTHROPIC_API_KEY=...`

3. Suba o app:

```bash
npm run dev
```

Abra http://localhost:3000, cole uma mensagem e clique em **Extrair**.

O formulário mostra um cardápio de exemplo recolhível com preços em reais. Após a
extração, o total dos itens acompanha as edições de nome e quantidade.
Se a mensagem contiver itens fora do cardápio, a extração retorna um erro
com os nomes indisponíveis. Para grafias com uma correspondência clara, o
formulário sugere o produto e mostra seu preço unitário. A confirmação
aplica os nomes sugeridos e valida o pedido pela API, sem uma segunda
chamada ao modelo. Se uma edição manual introduzir um item fora
do cardápio, corrija ou remova a linha para calcular o total e copiar o
pedido. Em pagamentos em dinheiro, preencha ou confira o valor
entregue para ver o troco ou quanto falta. Os preços de exemplo ficam em
`lib/cardapio.ts`.

> Nota LGPD: os free tiers (Gemini/Groq) podem usar os prompts para treino. Os casos de avaliação já são anonimizados, mas evite colar dados reais de clientes.

## API

`POST /api/extract`

```json
{ "texto": "2 x-burger, rua das Flores 123, pago no pix" }
```

Resposta `200`:

```json
{ "pedido": { "cliente": null, "itens": [...], ... }, "tentativas": 1, "uso": { "entrada": 512, "saida": 96 } }
```

| Status | Quando |
| ------ | ------ |
| `400`  | corpo/JSON inválido ou mensagem vazia |
| `422`  | saída da LLM incompatível com o schema ou itens fora do cardápio |
| `500`  | chave do provedor ausente (`GEMINI_API_KEY`/`ANTHROPIC_API_KEY`) |
| `502`  | falha do provedor (rede, 429, 5xx) após 1 retry |

Quando a resposta `422` traz `detalhes.revisao`, o formulário pode enviar
`{ "pedido": <pedido da revisão> }` para `PATCH /api/extract` após a
confirmação. A rota valida o schema e só retorna o pedido quando cada
item fora do cardápio tiver uma correção inequívoca.

Cada chamada tem timeout de 20s e **no máximo 1 retry** em falhas transitórias
(no Gemini, `429` de limite diário não é repetido — ver "Cota do free tier").

## Avaliação

A suíte (`evals/casos.json`) contém 26 mensagens anonimizadas com o resultado esperado, incluindo abreviações, endereço incompleto, quantidade por extenso e observações que indicam quantas unidades do item recebem cada personalização.

```bash
npm run eval      # roda a suíte de avaliação (chama a API; precisa de chave)
npm test          # suíte unitária — não chama API nenhuma
```

> `evals/eval.test.ts` é separado do `npm test` de propósito: rodar os testes
> não deve consumir cota da API.

O relatório mostra quantos casos foram comparados e quantos falharam na
extração. As taxas de acerto por campo e de pedidos completos consideram
os casos comparados. O relatório também lista as divergências de conteúdo
e as falhas de extração com seus respectivos motivos. Quando a divergência
está em `itens`, exibe os itens esperados e extraídos para revisão.

O cabeçalho registra o provedor, o ID de modelo configurado, os hashes
SHA-256 do prompt e dos casos avaliados e a versão do comparador. Os hashes
mudam quando o conteúdo avaliado muda. Ao alterar as regras de pontuação,
atualize `VERSAO_COMPARADOR` em `evals/rodar.ts`. Um ID como
`gemini-flash-lite-latest` identifica a configuração usada e pode resolver
para versões diferentes ao longo do tempo.

### Revisão das referências de itens

O comparador v1 exige uma correspondência por item e verifica nome,
quantidade e observação conforme os campos anotados. As referências revisadas
preservam a grafia dos produtos da mensagem, incluem o milkshake do caso
`item-composto` e anotam `null` para os itens sem observação em `tudo-junto`.
A comparação de prompts usa a mesma versão dessas referências nas duas rodadas.

**Comparação de 1º de dezembro de 2026** com `gemini-flash-lite-latest`,
comparador v1 e os mesmos 26 casos revisados. Cada rodada comparou os 26 casos
sem falhas de extração.

| Métrica | Prompt anterior | Prompt atualizado |
| --- | ---: | ---: |
| Acerto campo a campo | 94,7% (108/114) | 100% (114/114) |
| Pedidos totalmente corretos | 80,8% (21/26) | 100% (26/26) |
| Acerto em `itens` | 80,8% (21/26) | 100% (26/26) |

O prompt atualizado explicita a preservação de plurais e nomes compostos,
e pede `null` para observações ausentes. Os percentuais representam uma
rodada de cada prompt nesta suíte. A taxa cobre apenas os campos anotados.

- Prompt anterior (SHA-256): `eb32c0f44c254095bf9ac0dc1a849db11a45508e614978a21ff4eba4cbeb3ce1`
- Prompt atualizado (SHA-256): `93a33614ca5490be7ab1338033e47b27555b62d96777ae82b9b4814484f61dcf`
- Casos revisados (SHA-256): `0ae35d8ec544754f2e94b63c37ce37a3c37adbda04fdec08dc9dcdf25d6d0aeb`

**Linha de base de 1º de dezembro de 2026, antes da revisão das referências**,
com `gemini-flash-lite-latest` e comparador v1:

- **94,7% de acerto campo a campo** (108/114).
- **76,9% de pedidos totalmente corretos** (20/26).
- **76,9% no campo `itens`** (20/26). As seis divergências ocorreram nesse campo.
- **26/26 casos comparados** ao combinar a rodada principal (25 casos comparados
  e um `429`) com a reexecução do único caso pendente (`observacao-em-uma-unidade`).

Prompt SHA-256: `eb32c0f44c254095bf9ac0dc1a849db11a45508e614978a21ff4eba4cbeb3ce1`

Suíte completa SHA-256: `6d8b3840032955b9879cc125dda2e3a6f7ddcceb1d643a54cbee98658dd645f5`

**Resultado histórico** (`GEMINI_MODEL=gemini-flash-lite-latest`, 24 casos, antes das checagens de observações e itens extras):

- **Acerto geral (campo a campo): 95.5%**
- **Casos 100% corretos: 19/24 (79.2%)**
- Por campo: `cliente` 100%, `endereco.*` 100%, `formaPagamento` 100%,
  `telefone` 100%, `troco` 100%, `itens` **79.2% (19/24)**

Na rodada histórica, as cinco divergências ocorreram no campo `itens`.

### Cota do free tier

Quando o provedor é Gemini, `npm run eval` espera 4,5 segundos entre os
casos para reduzir falhas por limite de requisições por minuto. Esse
intervalo é aplicado na avaliação. O relatório indica a cobertura da
execução caso a API ainda retorne `429`.

Para repetir somente um caso pelo ID, use `EVAL_CASO`. Exemplo em PowerShell:

```powershell
$env:EVAL_CASO = "observacao-em-uma-unidade"
npm run eval
Remove-Item Env:EVAL_CASO
```

## PostgreSQL local

O banco da fila roda em um contêiner separado, disponível em
`127.0.0.1:5433`. Defina uma senha local em `EXTRATOR_POSTGRES_PASSWORD`
no `.env.local` e preencha `DATABASE_URL` no formato
`postgresql://extrator:<senha>@127.0.0.1:5433/extrator`.

```bash
docker compose --env-file .env.local up -d --wait postgres
docker compose --env-file .env.local exec postgres psql -U extrator -d extrator -c "\dt extrator.*"
```

Na primeira inicialização do volume, o PostgreSQL aplica a migração que
cria `lotes`, `trabalhos` e `lote_trabalhos`. O volume `postgres_dados`
guarda os dados entre reinícios.

### Enviar um lote

`POST /api/lotes` recebe uma origem e até 100 mensagens com IDs estáveis:

```json
{
  "origem": "formulario",
  "mensagens": [
    { "idMensagem": "msg-123", "texto": "2 x-burger e uma coca lata" }
  ]
}
```

Após salvar os trabalhos pendentes no banco, a rota retorna `202` com
`id` do lote, `totalMensagens` e o cabeçalho `Location` com o caminho de
consulta. Repetir a mesma origem e ID com o mesmo
texto reutiliza o trabalho existente. Texto diferente com a mesma chave
retorna `409` e cancela a gravação de todo o lote.

`GET /api/lotes/[id]` retorna os trabalhos na ordem do envio e a contagem
em `porEstado` para `pendente`, `processando`, `concluido` e `falha`. Em
`mensagens`, o campo `pedido` contém o resultado estruturado salvo pelo
worker ou `null` enquanto não houver resultado. `tentativas` conta as
reservas feitas, e `proximaTentativaEm` indica quando um trabalho pendente
pode ser reservado. Para testar as duas rotas
no PowerShell com o app rodando:

```powershell
$corpo = '{"origem":"formulario","mensagens":[{"idMensagem":"msg-123","texto":"2 x-burger e uma coca lata"}]}'
$lote = Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/lotes -ContentType 'application/json' -Body $corpo
Invoke-RestMethod -Uri "http://localhost:3000/api/lotes/$($lote.id)"
```

### Processar uma mensagem pendente

Se o volume do PostgreSQL foi criado antes da migração das reservas,
aplique essa migração uma vez ao banco existente:

```bash
docker compose --env-file .env.local exec -T postgres psql -U extrator -d extrator -v ON_ERROR_STOP=1 --single-transaction -f /docker-entrypoint-initdb.d/20261202010000_adiciona_reserva_e_resultado.sql
```

Para um volume que já tem a migração de reservas e ainda está na versão
anterior ao backoff, aplique a migração de retentativas uma vez:

```bash
docker compose --env-file .env.local exec -T postgres psql -U extrator -d extrator -v ON_ERROR_STOP=1 --single-transaction -f /docker-entrypoint-initdb.d/20261202160000_adiciona_retentativas.sql
```

Em um volume que já tem as retentativas, aplique a migração de pausas uma vez:

```bash
docker compose --env-file .env.local exec -T postgres psql -U extrator -d extrator -v ON_ERROR_STOP=1 --single-transaction -f /docker-entrypoint-initdb.d/20261202170000_adiciona_pausas_provedor.sql
```

Em um volume que já tem as pausas, aplique a migração do histórico uma vez:

```bash
docker compose --env-file .env.local exec -T postgres psql -U extrator -d extrator -v ON_ERROR_STOP=1 --single-transaction -f /docker-entrypoint-initdb.d/20261202180000_adiciona_historico_da_fila.sql
```

Com o PostgreSQL rodando e a chave do provedor no `.env.local`, execute:

```bash
npm run worker:uma-vez
```

Cada execução reserva um trabalho por até dois minutos, chama o extrator,
grava o resultado e encerra. A consulta do lote mostra o estado atualizado
e disponibiliza o pedido salvo.
Uma execução posterior pode recuperar uma reserva expirada. O token da
reserva impede que o worker anterior sobrescreva o resultado.

Cada reserva permite uma chamada ao provedor. Se a falha for temporária,
o trabalho volta para `pendente` com espera mínima de 2 segundos depois da
primeira tentativa e 4 depois da segunda, mais uma variação aleatória.
Quando o provedor pede uma espera maior, essa indicação prevalece. O limite
é de três tentativas por trabalho, incluindo reservas expiradas. Falhas
definitivas e trabalhos com tentativas esgotadas ficam no estado `falha`.

Ao receber uma indicação de cota diária esgotada, o worker devolve o trabalho
à fila e pausa novas chamadas de todas as réplicas daquele provedor até o
prazo informado pela API. Se o erro vier sem prazo, a pausa padrão é de
24 horas. Se a chave estiver ausente ou for recusada, a pausa fica ativa até
a retomada manual. O trabalho continua pendente com o mesmo saldo de tentativas.

Depois de corrigir a credencial no `.env.local`, recrie os workers para
carregar a chave atual e libere o provedor configurado:

```bash
docker compose --env-file .env.local --profile app up -d --scale worker=2 worker
npm run worker:retomar-provedor
```

### Consultar e reprocessar falhas

A fila de falhas é a lista de trabalhos no estado `falha` no PostgreSQL.
O histórico é gravado na mesma transação que altera o estado do trabalho.
Ele mostra reservas, expirações observadas, novos horários de tentativa,
pausas, conclusões, falhas e reprocessamentos. Falhas anteriores à migração
aparecem como `falha_anterior`, com o horário do registro feito pela migração.

Com o banco configurado no `.env.local`, liste as falhas e consulte pelo
mesmo par `origem` e `idMensagem` usado no envio do lote:

```bash
npm run fila:falhas -- listar
npm run fila:falhas -- listar 2
npm run fila:falhas -- historico loja-01 pedido-002
```

Após corrigir a causa da falha, passe o ciclo exibido na lista ou no histórico:

```bash
npm run fila:falhas -- reprocessar loja-01 pedido-002 1
```

O comando recoloca o mesmo trabalho na fila com três tentativas disponíveis
em um novo ciclo. Repetir o comando com o ciclo antigo devolve
`sem_falha_nesse_ciclo`. Todos os lotes vinculados ao trabalho continuam a
consultar o mesmo resultado. Para corrigir o texto enviado pelo cliente,
registre uma nova mensagem com outro identificador.

### Rodar a aplicação e dois workers no Docker

Com a migração de reservas aplicada, suba o perfil `app`:

```bash
docker compose --env-file .env.local --profile app up -d --build --wait --scale worker=2
docker compose --env-file .env.local --profile app ps
```

Abra o formulário em `http://localhost:3001`. Para enviar e consultar um lote
na aplicação em Docker, use essa porta nos exemplos anteriores. As duas
réplicas consultam a mesma fila e podem processar mensagens do mesmo lote
ao mesmo tempo. Para acompanhar os estados, consulte o lote ou rode:

```bash
docker compose --env-file .env.local --profile app logs -f worker
```

Para parar a aplicação e os workers mantendo o PostgreSQL disponível:

```bash
docker compose --env-file .env.local --profile app stop worker web
```

### Demonstração da fila no Docker

Com Node.js e Docker Compose disponíveis e o Docker em execução:

```bash
npm run demo:fila
```

A demo cria um projeto Docker separado com a aplicação, dois workers,
PostgreSQL e um servidor local que responde no formato da API do Gemini.
Ela usa credenciais fictícias e roda sem `.env.local`, chave de API ou
portas publicadas no computador.

- **Duplicata.** Duas requisições simultâneas enviam a mesma mensagem.
  A saída mostra dois IDs de lote, um trabalho compartilhado, um pedido
  persistido no PostgreSQL e uma chamada ao simulador.
- **429 temporário.** O simulador pede uma espera de três segundos na primeira
  chamada e retorna o pedido na segunda. A saída mostra quando o worker
  registrou a falha e o reagendamento, o horário previsto e o horário em que
  a segunda tentativa começou. A demo confirma que o worker respeitou o
  prazo e que o pedido foi concluído com duas tentativas.
- **Queda de worker.** A demo para a segunda réplica para saber qual worker
  vai pegar o trabalho. Quando o simulador recebe a chamada, ele segura a
  resposta. O Docker encerra o primeiro worker à força e religa o segundo.
  Para a demo terminar rápido, o verificador encurta para três segundos o
  prazo da reserva no banco de teste. A saída mostra a segunda réplica
  reservando o mesmo trabalho após o prazo e concluindo na segunda tentativa.
- **Falha definitiva e reprocessamento.** O simulador retorna um item fora
  do cardápio. A demo vê o trabalho na fila de falhas depois de uma tentativa,
  corrige a resposta simulada e chama o comando de reprocessamento com a chave
  e o ciclo originais. O mesmo trabalho conclui no segundo ciclo, mantém o
  histórico da falha e grava um único pedido. Repetir o comando do primeiro
  ciclo é recusado.

Ao final, a demo remove os próprios contêineres e o volume de teste.

## Estrutura

```
schemas/pedido.ts          schema Zod do pedido (fonte única da verdade)
lib/erros.ts               erros compartilhados
lib/provedores/            adaptadores (anthropic, gemini) + seleção por env
lib/extrair-pedido.ts      valida a entrada, delega ao provedor, retry
app/api/extract/route.ts   rota POST /api/extract
app/components/            UI (textarea + formulário editável)
evals/                     casos + runner de avaliação
```
