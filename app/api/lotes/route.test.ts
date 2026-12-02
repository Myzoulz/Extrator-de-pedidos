import { afterEach, describe, expect, it, vi } from "vitest";
import { ConflitoMensagemError, registrarLote } from "@/lib/lotes/repositorio";
import { POST } from "./route";

vi.mock("@/lib/lotes/repositorio", async (importarOriginal) => ({
  ...await importarOriginal<typeof import("@/lib/lotes/repositorio")>(),
  registrarLote: vi.fn(),
}));

const lote = { origem: "teste", mensagens: [{ idMensagem: "msg-1", texto: "Uma coca lata" }] };

function requisicao(corpo: string) {
  return new Request("http://localhost/api/lotes", { method: "POST", body: corpo });
}

describe("POST /api/lotes", () => {
  afterEach(() => {
    vi.mocked(registrarLote).mockReset();
  });

  it.each([
    { caso: "JSON malformado", corpo: "{" },
    { caso: "lote vazio", corpo: JSON.stringify({ origem: "teste", mensagens: [] }) },
    { caso: "mensagem sem ID", corpo: JSON.stringify({ origem: "teste", mensagens: [{ texto: "Uma coca lata" }] }) },
    { caso: "texto com caractere nulo", corpo: JSON.stringify({ origem: "teste", mensagens: [{ idMensagem: "msg-1", texto: "\0" }] }) },
  ])("rejeita $caso antes de acessar o banco", async ({ corpo }) => {
    const resposta = await POST(requisicao(corpo));

    expect(resposta.status).toBe(400);
    expect(registrarLote).not.toHaveBeenCalled();
  });

  it("retorna 202 e o identificador do lote salvo", async () => {
    const resultado = { id: "1e98a67b-bee0-4dee-84cc-bb1139e14635", totalMensagens: 1 };
    vi.mocked(registrarLote).mockResolvedValue(resultado);

    const resposta = await POST(requisicao(JSON.stringify(lote)));

    expect(resposta.status).toBe(202);
    expect(resposta.headers.get("location")).toBe(`/api/lotes/${resultado.id}`);
    expect(await resposta.json()).toEqual(resultado);
    expect(registrarLote).toHaveBeenCalledExactlyOnceWith(lote);
  });

  it("retorna 409 quando a origem já usou o ID para outro conteúdo", async () => {
    vi.mocked(registrarLote).mockRejectedValue(new ConflitoMensagemError("msg-1"));

    const resposta = await POST(requisicao(JSON.stringify(lote)));

    expect(resposta.status).toBe(409);
    expect(await resposta.json()).toMatchObject({ idMensagem: "msg-1" });
  });
});
