import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { setTimeout as aguardar } from "node:timers/promises";
import { promisify } from "node:util";
import { acessarBanco, encerrarBanco } from "@/lib/banco";
import { consultarHistorico, type listarFalhas } from "@/lib/trabalhos/falhas";
import type { Pedido } from "@/schemas/pedido";

const origem = "demo";
const textoPedido = "Quero dois x-burgers, pago no Pix.";
const api = "http://web:3000/api/lotes";
const simulador = "http://simulador:3010";
const idMensagemQueda = "pedido-003";
const executarComando = promisify(execFile);

interface Lote {
  id: string;
}

interface Trabalho {
  trabalhoId: string;
  estado: string;
  pedido: Pedido | null;
  tentativas: number;
}

async function enviarLote(idMensagem: string, texto: string): Promise<Lote> {
  const resposta = await fetch(api, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ origem, mensagens: [{ idMensagem, texto }] }),
    signal: AbortSignal.timeout(5_000),
  });
  assert.equal(resposta.status, 202, "A API deve aceitar o lote.");
  return resposta.json();
}

async function aguardarEstadoFinal(lotes: Lote[], esperado: "concluido" | "falha" = "concluido") {
  const limite = Date.now() + 25_000;
  const inesperado = esperado === "concluido" ? "falha" : "concluido";
  while (Date.now() < limite) {
    const trabalhos = await Promise.all(lotes.map(async ({ id }) => {
      const resposta = await fetch(`${api}/${id}`, { signal: AbortSignal.timeout(5_000) });
      assert.ok(resposta.ok, `Falha ao consultar lote ${id}: HTTP ${resposta.status}`);
      const { mensagens }: { mensagens: Trabalho[] } = await resposta.json();
      assert.equal(mensagens.length, 1);
      assert.notEqual(mensagens[0].estado, inesperado, `O trabalho deveria terminar em ${esperado}.`);
      return mensagens[0];
    }));
    if (trabalhos.every(({ estado }) => estado === esperado)) return trabalhos;
    await aguardar(250);
  }
  throw new Error(`Tempo da demonstração esgotado aguardando o estado ${esperado}.`);
}

async function contarChamadas(cenario: "duplicata" | "retentativa" | "queda" | "falha"): Promise<number> {
  const resposta = await fetch(`${simulador}/estado`, { signal: AbortSignal.timeout(5_000) });
  assert.ok(resposta.ok);
  const { chamadas } = await resposta.json();
  return chamadas[cenario];
}

async function confirmarPedidoUnico(idMensagem: string) {
  const { rows: [linha] } = await acessarBanco().query<{ trabalhos: number; pedidos: number }>(
    `SELECT count(*)::int AS trabalhos, count(pedido)::int AS pedidos
     FROM extrator.trabalhos WHERE origem = $1 AND id_mensagem = $2`,
    [origem, idMensagem],
  );
  assert.deepEqual(linha, { trabalhos: 1, pedidos: 1 });
  return linha;
}

async function verificarDuplicata() {
  const idMensagem = "pedido-001";
  const lotes = await Promise.all([enviarLote(idMensagem, textoPedido), enviarLote(idMensagem, textoPedido)]);
  assert.notEqual(lotes[0].id, lotes[1].id, "Devem existir dois lotes distintos.");
  const [primeiro, segundo] = await aguardarEstadoFinal(lotes);
  assert.equal(primeiro.trabalhoId, segundo.trabalhoId, "Os lotes devem reutilizar o mesmo trabalho.");
  assert.deepEqual(primeiro.pedido, segundo.pedido);
  assert.equal(primeiro.pedido?.itens[0].quantidade, 2);
  assert.equal(primeiro.tentativas, 1);

  const linha = await confirmarPedidoUnico(idMensagem);
  const chamadas = await contarChamadas("duplicata");
  assert.equal(chamadas, 1, "Só um worker deve chamar o provedor para esta mensagem.");

  console.log(JSON.stringify({
    cenario: "duplicata",
    lotes: lotes.map(({ id }) => id),
    trabalhoCompartilhado: primeiro.trabalhoId,
    trabalhosNoBanco: linha.trabalhos,
    pedidosPersistidos: linha.pedidos,
    chamadasAoSimulador: chamadas,
  }, null, 2));
}

async function verificarRetentativa() {
  const idMensagem = "pedido-002";
  const lote = await enviarLote(idMensagem, `${textoPedido} [demo-429]`);
  const [trabalho] = await aguardarEstadoFinal([lote]);
  assert.ok(trabalho.pedido);
  assert.equal(trabalho.tentativas, 2);

  const historico = await consultarHistorico({ origem, idMensagem });
  assert.ok(historico);
  assert.equal(historico.trabalhoId, trabalho.trabalhoId);
  assert.deepEqual(historico.eventos.map(({ evento, tentativa }) => [evento, tentativa]), [
    ["reservado", 1],
    ["retry_agendado", 1],
    ["reservado", 2],
    ["concluido", 2],
  ]);

  const [primeira, agendamento, segunda] = historico.eventos;
  assert.ok(agendamento.proximaTentativaEm);
  const previstoMs = Date.parse(agendamento.proximaTentativaEm);
  const ocorridoMs = Date.parse(segunda.registradoEm);
  assert.ok(previstoMs - Date.parse(primeira.registradoEm) >= 3_000, "O prazo deve respeitar os 3 segundos do 429.");
  assert.ok(ocorridoMs >= previstoMs, "O worker deve esperar até o horário agendado.");
  const chamadas = await contarChamadas("retentativa");
  assert.equal(chamadas, 2);

  console.log(JSON.stringify({
    cenario: "429_temporario",
    lote: lote.id,
    trabalho: trabalho.trabalhoId,
    estado: trabalho.estado,
    tentativas: trabalho.tentativas,
    chamadasAoSimulador: chamadas,
    historico: historico.eventos.map(({ evento, tentativa, registradoEm, proximaTentativaEm }) => ({
      evento,
      tentativa,
      registradoEm,
      ...(proximaTentativaEm && { proximaTentativaEm }),
    })),
  }, null, 2));
}

async function prepararQueda() {
  const lote = await enviarLote(idMensagemQueda, `${textoPedido} [demo-queda]`);
  const limite = Date.now() + 25_000;
  while (Date.now() < limite) {
    if (await contarChamadas("queda") === 1) {
      const historico = await consultarHistorico({ origem, idMensagem: idMensagemQueda });
      assert.ok(historico);
      assert.equal(historico.estado, "processando");
      assert.equal(historico.tentativas, 1);
      console.log(JSON.stringify({ lote: lote.id, trabalho: historico.trabalhoId, estadoAntesDaQueda: historico.estado }));
      return;
    }
    await aguardar(250);
  }
  throw new Error("O simulador não recebeu a primeira chamada do cenário de queda.");
}

async function verificarRecuperacao(lote: string) {
  const { rows: [reserva] } = await acessarBanco().query<{ id: string; expiraEm: Date }>(
    `UPDATE extrator.trabalhos
     SET reserva_expira_em = clock_timestamp() + interval '3 seconds'
     WHERE origem = $1 AND id_mensagem = $2 AND estado = 'processando'
       AND tentativas = 1 AND reserva_expira_em > clock_timestamp()
     RETURNING id, reserva_expira_em AS "expiraEm"`,
    [origem, idMensagemQueda],
  );
  assert.ok(reserva, "A reserva do worker interrompido deve continuar ativa.");
  const [trabalho] = await aguardarEstadoFinal([{ id: lote }]);
  assert.equal(trabalho.trabalhoId, reserva.id);
  assert.ok(trabalho.pedido);
  assert.equal(trabalho.tentativas, 2);

  const historico = await consultarHistorico({ origem, idMensagem: idMensagemQueda });
  assert.ok(historico);
  assert.equal(historico.trabalhoId, trabalho.trabalhoId);
  assert.deepEqual(historico.eventos.map(({ evento, tentativa }) => [evento, tentativa]), [
    ["reservado", 1],
    ["reserva_expirada", 1],
    ["reservado", 2],
    ["concluido", 2],
  ]);
  const [, expiracao, retomada] = historico.eventos;
  assert.ok(Date.parse(expiracao.registradoEm) >= reserva.expiraEm.getTime());
  assert.ok(Date.parse(retomada.registradoEm) >= reserva.expiraEm.getTime());
  const { pedidos } = await confirmarPedidoUnico(idMensagemQueda);
  const chamadas = await contarChamadas("queda");
  assert.equal(chamadas, 2);

  console.log(JSON.stringify({
    cenario: "queda_de_worker",
    lote,
    trabalho: trabalho.trabalhoId,
    reservaExpiraEm: reserva.expiraEm,
    reservaExpiradaRegistradaEm: expiracao.registradoEm,
    reservadoPeloSegundoWorkerEm: retomada.registradoEm,
    estado: trabalho.estado,
    tentativas: trabalho.tentativas,
    pedidosPersistidos: pedidos,
    chamadasAoSimulador: chamadas,
  }, null, 2));
}

async function executarFila(...args: string[]) {
  const { stdout } = await executarComando(
    process.execPath, ["--import", "tsx", "scripts/fila-de-falhas.ts", ...args], { timeout: 10_000 },
  );
  return JSON.parse(stdout);
}

async function verificarFalhaEReprocessamento() {
  const idMensagem = "pedido-004";
  const lote = await enviarLote(idMensagem, `${textoPedido} [demo-falha]`);
  const [trabalhoFalho] = await aguardarEstadoFinal([lote], "falha");
  assert.equal(trabalhoFalho.pedido, null);
  assert.equal(trabalhoFalho.tentativas, 1);
  assert.equal(await contarChamadas("falha"), 1);

  const { falhas }: Awaited<ReturnType<typeof listarFalhas>> = await executarFila("listar");
  const falha = falhas.find(item => item.origem === origem && item.idMensagem === idMensagem);
  assert.ok(falha, "O trabalho deve aparecer na fila de falhas.");
  assert.equal(falha.trabalhoId, trabalhoFalho.trabalhoId);
  assert.equal(falha.motivoFalha, "item_fora_do_cardapio");
  assert.equal(falha.ciclo, 1);

  const correcao = await fetch(`${simulador}/corrigir-falha`, { method: "POST", signal: AbortSignal.timeout(5_000) });
  assert.equal(correcao.status, 204);
  const reprocessado = await executarFila("reprocessar", origem, idMensagem, String(falha.ciclo));
  assert.deepEqual(reprocessado, { estado: "reprocessado", trabalhoId: falha.trabalhoId, ciclo: 2 });
  await assert.rejects(
    executarFila("reprocessar", origem, idMensagem, String(falha.ciclo)),
    { code: 1, stdout: /"estado":"sem_falha_nesse_ciclo"/ },
  );

  const [concluido] = await aguardarEstadoFinal([lote]);
  assert.equal(concluido.trabalhoId, falha.trabalhoId);
  assert.ok(concluido.pedido);
  assert.equal(concluido.tentativas, 1);
  const historico = await consultarHistorico({ origem, idMensagem });
  assert.ok(historico);
  assert.deepEqual(historico.eventos.map(({ ciclo, tentativa, evento }) => [ciclo, tentativa, evento]), [
    [1, 1, "reservado"],
    [1, 1, "falha"],
    [2, 0, "reprocessado"],
    [2, 1, "reservado"],
    [2, 1, "concluido"],
  ]);
  const filaAtual: Awaited<ReturnType<typeof listarFalhas>> = await executarFila("listar");
  assert.ok(!filaAtual.falhas.some(({ trabalhoId }) => trabalhoId === falha.trabalhoId));

  const { pedidos } = await confirmarPedidoUnico(idMensagem);
  const chamadas = await contarChamadas("falha");
  assert.equal(chamadas, 2);
  console.log(JSON.stringify({
    cenario: "falha_e_reprocessamento",
    lote: lote.id,
    falhaNaFila: falha,
    reprocessamento: reprocessado,
    repeticaoDoCicloAntigo: "sem_falha_nesse_ciclo",
    estadoFinal: concluido.estado,
    pedidosPersistidos: pedidos,
    chamadasAoSimulador: chamadas,
    historico: historico.eventos,
  }, null, 2));
}

async function executar() {
  try {
    const [etapa, lote] = process.argv.slice(2);
    if (etapa === "preparar-queda") {
      await prepararQueda();
    } else if (etapa === "verificar-recuperacao") {
      assert.ok(lote);
      await verificarRecuperacao(lote);
      await verificarFalhaEReprocessamento();
    } else {
      await verificarDuplicata();
      await verificarRetentativa();
    }
  } finally {
    await encerrarBanco();
  }
}

executar().catch((erro: unknown) => {
  console.error(erro);
  process.exitCode = 1;
});
