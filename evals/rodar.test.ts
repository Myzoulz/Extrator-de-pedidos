import { describe, expect, it } from "vitest";
import { compararCaso, normalizar } from "./rodar";
import type { Pedido } from "@/schemas/pedido";

const pedidoBase: Pedido = {
  cliente: "Ana",
  telefone: null,
  endereco: {
    rua: "Rua das Flores",
    numero: "123",
    complemento: "apto 4",
    bairro: null,
    cidade: null,
    referencia: null,
  },
  itens: [
    { nome: "x-burger", quantidade: 2, observacao: null },
    { nome: "coca lata", quantidade: 1, observacao: null },
  ],
  formaPagamento: "pix",
  troco: null,
  observacoes: null,
};

describe("normalizar", () => {
  it("ignora acentos, caixa e espaços", () => {
    expect(normalizar("  X-BÚrger  ")).toBe("x-burger");
  });
});

describe("compararCaso", () => {
  it("marca tudo certo quando o pedido bate", () => {
    const comparacoes = compararCaso(
      {
        cliente: "ana",
        endereco: { rua: "rua das flores", numero: "123" },
        itens: [
          { nome: "x-burger", quantidade: 2 },
          { nome: "coca lata", quantidade: 1 },
        ],
        formaPagamento: "pix",
      },
      pedidoBase,
    );
    expect(comparacoes.every((c) => c.ok)).toBe(true);
  });

  it("detecta campos errados", () => {
    const comparacoes = compararCaso(
      { cliente: "Bruno", itens: [{ nome: "pizza" }] },
      pedidoBase,
    );
    const porCampo = Object.fromEntries(comparacoes.map((c) => [c.campo, c.ok]));
    expect(porCampo.cliente).toBe(false);
    expect(porCampo.itens).toBe(false);
  });

  it("aceita item previsto sem quantidade declarada", () => {
    const comparacoes = compararCaso(
      { itens: [{ nome: "x-burger" }] },
      { ...pedidoBase, itens: pedidoBase.itens.slice(0, 1) },
    );
    expect(comparacoes[0].ok).toBe(true);
  });

  it.each([
    { caso: "item extra", item: { nome: "batata frita", quantidade: 1, observacao: null } },
    { caso: "linha duplicada", item: pedidoBase.itens[0] },
  ])("rejeita $caso mesmo quando todos os itens esperados foram encontrados", ({ item }) => {
    const esperado = { itens: pedidoBase.itens };
    const obtido = { ...pedidoBase, itens: [...pedidoBase.itens, item] };

    expect(compararCaso(esperado, obtido)).toEqual([{ campo: "itens", ok: false }]);
  });

  it("exige zero itens quando a lista esperada está vazia", () => {
    const esperado = { itens: [] };

    expect(compararCaso(esperado, { ...pedidoBase, itens: [] })).toEqual([{ campo: "itens", ok: true }]);
    expect(compararCaso(esperado, pedidoBase)).toEqual([{ campo: "itens", ok: false }]);
    expect(compararCaso(esperado, null)).toEqual([{ campo: "itens", ok: false }]);
  });

  it("avalia apenas os campos anotados quando itens está ausente", () => {
    expect(compararCaso({ cliente: "Ana" }, pedidoBase)).toEqual([{ campo: "cliente", ok: true }]);
  });

  it("rejeita quantidade diferente em uma lista com os mesmos produtos", () => {
    const esperado = { itens: [{ nome: "x-burger", quantidade: 1 }, { nome: "coca lata", quantidade: 1 }] };

    expect(compararCaso(esperado, pedidoBase)).toEqual([{ campo: "itens", ok: false }]);
  });

  it("rejeita nao_informado como observação de item quando a referência pede null", () => {
    const item = pedidoBase.itens[0];
    const esperado = { itens: [item] };
    const obtido = { ...pedidoBase, itens: [{ ...item, observacao: "nao_informado" }] };

    expect(compararCaso(esperado, obtido)).toEqual([{ campo: "itens", ok: false }]);
  });

  it("exige o alcance da observação na mesma linha da quantidade total", () => {
    const item = { nome: "x-burger", quantidade: 2, observacao: "um dos burgers sem cebola" };
    const esperado = { itens: [item] };

    expect(compararCaso(esperado, { ...pedidoBase, itens: [item] }))
      .toEqual([{ campo: "itens", ok: true }]);
    expect(compararCaso(esperado, { ...pedidoBase, itens: [{ ...item, observacao: "sem cebola" }] }))
      .toEqual([{ campo: "itens", ok: false }]);
    expect(compararCaso(esperado, {
      ...pedidoBase,
      itens: [
        { ...item, quantidade: 1, observacao: "sem cebola" },
        { ...item, quantidade: 1, observacao: null },
      ],
    })).toEqual([{ campo: "itens", ok: false }]);
  });
});
