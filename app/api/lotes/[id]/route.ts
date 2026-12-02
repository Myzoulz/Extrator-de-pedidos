import { z } from "zod";
import { consultarLote } from "@/lib/lotes/repositorio";

const idSchema = z.uuid();
const headers = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!idSchema.safeParse(id).success) {
    return Response.json({ erro: "ID de lote inválido." }, { status: 400, headers });
  }

  try {
    const lote = await consultarLote(id);
    if (!lote) {
      return Response.json({ erro: "Lote não encontrado." }, { status: 404, headers });
    }

    return Response.json(lote, { headers });
  } catch (erro) {
    console.error("[lotes] Falha ao consultar lote.", erro instanceof Error ? erro.name : undefined);
    return Response.json({ erro: "Não foi possível consultar o lote." }, { status: 500, headers });
  }
}
