import { encerrarBanco } from "@/lib/banco";
import { processarUmTrabalho } from "@/lib/trabalhos/processar";

async function executar() {
  try {
    console.log(JSON.stringify(await processarUmTrabalho()));
  } finally {
    await encerrarBanco();
  }
}

executar().catch((erro: unknown) => {
  console.error("[worker] Falha ao processar trabalho.", erro instanceof Error ? erro.name : undefined);
  process.exitCode = 1;
});
