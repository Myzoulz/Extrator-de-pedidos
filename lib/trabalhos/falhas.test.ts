import { beforeEach, describe, expect, it, vi } from "vitest";
import { consultarHistorico, listarFalhas, reprocessarFalha } from "./falhas";

const { consultar } = vi.hoisted(() => ({ consultar: vi.fn() }));

vi.mock("@/lib/banco", () => ({
  acessarBanco: () => ({ query: consultar }),
}));

const chave = { origem: "loja", idMensagem: "pedido-1" };

beforeEach(() => consultar.mockReset());

describe("fila de falhas", () => {
  it("pagina as falhas atuais", async () => {
    const falha = { ...chave, trabalhoId: "trabalho-1", ciclo: 1 };
    consultar.mockResolvedValue({ rows: [falha] });

    await expect(listarFalhas(2)).resolves.toEqual({ pagina: 2, falhas: [falha] });
    expect(consultar).toHaveBeenCalledWith(expect.any(String), [50, 50]);
  });

  it("consulta o histórico pela chave original e sinaliza chave inexistente", async () => {
    const historico = { ...chave, ciclo: 2, eventos: [{ ciclo: 1, evento: "falha" }] };
    consultar.mockResolvedValueOnce({ rows: [historico] }).mockResolvedValueOnce({ rows: [] });

    await expect(consultarHistorico(chave)).resolves.toEqual(historico);
    await expect(consultarHistorico(chave)).resolves.toBeNull();
    expect(consultar).toHaveBeenCalledWith(expect.any(String), ["loja", "pedido-1"]);
  });

  it("retorna o mesmo trabalho no novo ciclo e sinaliza reprocessamento indisponível", async () => {
    const trabalho = { trabalhoId: "trabalho-1", ciclo: 2 };
    consultar.mockResolvedValueOnce({ rows: [trabalho] }).mockResolvedValueOnce({ rows: [] });

    await expect(reprocessarFalha(chave, 1)).resolves.toEqual(trabalho);
    await expect(reprocessarFalha(chave, 1)).resolves.toBeNull();
    expect(consultar).toHaveBeenCalledWith(expect.any(String), ["loja", "pedido-1", 1]);
  });
});
