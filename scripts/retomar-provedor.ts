import { encerrarBanco } from "@/lib/banco";
import { getProvedor } from "@/lib/provedores";
import { retomarProvedor } from "@/lib/trabalhos/repositorio";

async function executar() {
  try {
    const { nome: provedor } = getProvedor();
    const retomado = await retomarProvedor(provedor);
    console.log(JSON.stringify({ provedor, estado: retomado ? "provedor_retomado" : "sem_pausa_registrada" }));
  } finally {
    await encerrarBanco();
  }
}

executar().catch((erro: unknown) => {
  console.error("[worker] Falha ao retomar o provedor.", erro instanceof Error ? erro.name : undefined);
  process.exitCode = 1;
});
