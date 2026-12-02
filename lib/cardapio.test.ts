import { describe, expect, it } from "vitest";
import { pedidoSchema } from "@/schemas/pedido";
import { calcularValoresPedido, sugerirProduto } from "./cardapio";

const pedido = pedidoSchema.parse({
  itens: [{ nome: "X-BURGUER", quantidade: 2 }, { nome: "coca em lata" }],
  formaPagamento: "dinheiro",
  troco: 50,
});

describe("sugerirProduto", () => {
  it.each([
    ["xis-burguer", { nome: "X-burger", precoCentavos: 1890 }],
    ["batat frita", { nome: "Batata frita", precoCentavos: 1490 }],
    ["coca alta", { nome: "Coca lata", precoCentavos: 650 }],
    ["vitamina", null],
    ["água com gás", null],
    ["x-burguer", null],
  ])("busca uma correção segura para %s", (nome, sugestao) => {
    expect(sugerirProduto(nome)).toEqual(sugestao);
  });
});

describe("calcularValoresPedido", () => {
  it("reconhece variações cadastradas e calcula o total e o troco em centavos", () => {
    expect(calcularValoresPedido(pedido)).toEqual({
      valoresItens: [
        { unitarioCentavos: 1890, subtotalCentavos: 3780 },
        { unitarioCentavos: 650, subtotalCentavos: 650 },
      ],
      totalCentavos: 4430,
      saldoCentavos: 570,
    });
  });

  it("sinaliza pagamentos em dinheiro abaixo do total e pagamentos exatos", () => {
    expect(calcularValoresPedido({ ...pedido, troco: 40 }).saldoCentavos).toBe(-430);
    expect(calcularValoresPedido({ ...pedido, troco: 44.3 }).saldoCentavos).toBe(0);
  });

  it("calcula troco apenas para dinheiro com valor entregue informado", () => {
    expect(calcularValoresPedido({ ...pedido, formaPagamento: "pix" }).saldoCentavos).toBeNull();
    expect(calcularValoresPedido({ ...pedido, troco: null }).saldoCentavos).toBeNull();
  });

  it("não apresenta total ou troco quando há item sem preço", () => {
    const abreviado = { nome: "refrigerante", quantidade: 1, observacao: null };
    const valores = calcularValoresPedido({ ...pedido, itens: [...pedido.itens, abreviado] });

    expect(valores.valoresItens[2]).toEqual({ unitarioCentavos: null, subtotalCentavos: null });
    expect(valores.totalCentavos).toBeNull();
    expect(valores.saldoCentavos).toBeNull();
  });

  it("não apresenta total para um pedido vazio ou com quantidade fracionada", () => {
    expect(calcularValoresPedido({ ...pedido, itens: [] }).totalCentavos).toBeNull();
    const item = { ...pedido.itens[1], quantidade: 1.5 };
    expect(calcularValoresPedido({ ...pedido, itens: [item] }).totalCentavos).toBeNull();
  });
});
