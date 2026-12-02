import { setTimeout as aguardar } from "node:timers/promises";
import { encerrarBanco } from "@/lib/banco";
import { processarUmTrabalho } from "@/lib/trabalhos/processar";

let encerrando = false;

function sinalizarEncerramento() {
  encerrando = true;
}

process.once("SIGTERM", sinalizarEncerramento);
process.once("SIGINT", sinalizarEncerramento);

async function executar() {
  try {
    while (!encerrando) {
      const resultado = await processarUmTrabalho();
      if (resultado.estado === "fila_vazia") {
        if (!encerrando) await aguardar(1_000);
      } else {
        console.log(JSON.stringify(resultado));
      }
    }
  } finally {
    await encerrarBanco();
  }
}

executar().catch((erro: unknown) => {
  console.error("[worker] Falha ao acessar a fila.", erro instanceof Error ? erro.name : undefined);
  process.exitCode = 1;
});
