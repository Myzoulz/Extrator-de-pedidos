import { z } from "zod";
import { encerrarBanco } from "@/lib/banco";
import { consultarHistorico, listarFalhas, reprocessarFalha } from "@/lib/trabalhos/falhas";
import { chaveMensagemSchema } from "@/schemas/lote";

const numeroPositivo = z.string().regex(/^[1-9]\d*$/).transform(Number)
  .pipe(z.number().int().min(1).max(2_147_483_647));
const argumentosSchema = z.union([
  z.tuple([z.literal("listar"), numeroPositivo]).or(z.tuple([z.literal("listar")])),
  z.tuple([z.literal("historico"), chaveMensagemSchema.shape.origem, chaveMensagemSchema.shape.idMensagem]),
  z.tuple([
    z.literal("reprocessar"), chaveMensagemSchema.shape.origem, chaveMensagemSchema.shape.idMensagem, numeroPositivo,
  ]),
]);

async function executar() {
  const argumentos = argumentosSchema.safeParse(process.argv.slice(2));
  if (!argumentos.success) {
    console.error("Uso: npm run fila:falhas -- listar [página] | historico <origem> <idMensagem> | reprocessar <origem> <idMensagem> <ciclo>");
    process.exitCode = 1;
    return;
  }

  const [acao, origemOuPagina, idMensagem, ciclo] = argumentos.data;
  try {
    if (acao === "listar") {
      console.log(JSON.stringify(await listarFalhas(origemOuPagina ?? 1), null, 2));
      return;
    }

    if (acao === "historico") {
      const historico = await consultarHistorico({ origem: origemOuPagina, idMensagem });
      console.log(JSON.stringify(historico ?? { estado: "nao_encontrado" }, null, 2));
      if (!historico) process.exitCode = 1;
      return;
    }

    const trabalho = await reprocessarFalha({ origem: origemOuPagina, idMensagem }, ciclo);
    console.log(JSON.stringify(trabalho ? { estado: "reprocessado", ...trabalho } : { estado: "sem_falha_nesse_ciclo" }));
    if (!trabalho) process.exitCode = 1;
  } finally {
    await encerrarBanco();
  }
}

executar().catch((erro: unknown) => {
  console.error("[fila] Falha ao acessar o banco.", erro instanceof Error ? erro.name : undefined);
  process.exitCode = 1;
});
