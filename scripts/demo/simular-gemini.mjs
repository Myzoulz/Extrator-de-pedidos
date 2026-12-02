import { createServer } from "node:http";

const chamadas = { duplicata: 0, retentativa: 0, queda: 0, falha: 0 };
const marcadores = [
  ["[demo-429]", "retentativa"],
  ["[demo-queda]", "queda"],
  ["[demo-falha]", "falha"],
];
let falhaCorrigida = false;

createServer(async (requisicao, resposta) => {
  resposta.setHeader("Content-Type", "application/json");
  if (requisicao.method === "GET" && requisicao.url === "/estado") {
    resposta.end(JSON.stringify({ chamadas }));
    return;
  }
  if (requisicao.method === "POST" && requisicao.url === "/corrigir-falha") {
    falhaCorrigida = true;
    resposta.writeHead(204).end();
    return;
  }

  if (requisicao.method !== "POST" || !requisicao.url?.endsWith(":generateContent")) {
    resposta.writeHead(404).end(JSON.stringify({ erro: "Rota desconhecida no simulador." }));
    return;
  }

  let corpo = "";
  requisicao.setEncoding("utf8");
  for await (const parte of requisicao) corpo += parte;
  const cenario = marcadores.find(([marcador]) => corpo.includes(marcador))?.[1] ?? "duplicata";
  chamadas[cenario]++;

  if (cenario === "queda" && chamadas.queda === 1) return;

  if (cenario === "retentativa" && chamadas.retentativa === 1) {
    resposta.writeHead(429).end(JSON.stringify({
      error: {
        code: 429,
        message: "Rate limit per minute",
        status: "RESOURCE_EXHAUSTED",
        details: [{
          "@type": "type.googleapis.com/google.rpc.RetryInfo",
          retryDelay: "3s",
        }],
      },
    }));
    return;
  }

  const nome = cenario === "falha" && !falhaCorrigida ? "vitamina" : "x-burger";
  resposta.end(JSON.stringify({
    candidates: [{
      content: {
        role: "model",
        parts: [{
          functionCall: {
            name: "registrar_pedido",
            args: { itens: [{ nome, quantidade: 2 }], formaPagamento: "pix" },
          },
        }],
      },
      finishReason: "STOP",
    }],
    usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10 },
  }));
}).listen(3010, "0.0.0.0");
