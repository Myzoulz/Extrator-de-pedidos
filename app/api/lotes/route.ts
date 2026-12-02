import { ConflitoMensagemError, registrarLote } from "@/lib/lotes/repositorio";
import { loteEntradaSchema } from "@/schemas/lote";

export async function POST(request: Request) {
  let corpo: unknown;
  try {
    corpo = await request.json();
  } catch {
    return Response.json({ erro: "Corpo da requisição não é um JSON válido." }, { status: 400 });
  }

  const entrada = loteEntradaSchema.safeParse(corpo);
  if (!entrada.success) {
    return Response.json({ erro: "Lote inválido.", detalhes: entrada.error.issues }, { status: 400 });
  }

  try {
    const lote = await registrarLote(entrada.data);
    return Response.json(lote, { status: 202, headers: { Location: `/api/lotes/${lote.id}` } });
  } catch (erro) {
    if (erro instanceof ConflitoMensagemError) {
      return Response.json({ erro: erro.message, idMensagem: erro.idMensagem }, { status: 409 });
    }

    console.error("[lotes] Falha ao gravar lote.", erro instanceof Error ? erro.name : undefined);
    return Response.json({ erro: "Não foi possível salvar o lote." }, { status: 500 });
  }
}
