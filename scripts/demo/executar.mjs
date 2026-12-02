import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const raiz = fileURLToPath(new URL("../../", import.meta.url));
const projeto = `extrator-demo-${randomUUID().slice(0, 8)}`;
const base = ["compose", "--project-name", projeto, "--file", "compose.demo.yaml"];
const interrupcao = new AbortController();
const verificador = ["node", "--import", "tsx", "scripts/demo/verificar-fila.ts"];

function docker(args, signal, capturar = false) {
  return new Promise((resolve, reject) => {
    const stdio = capturar ? ["ignore", "pipe", "inherit"] : "inherit";
    const processo = spawn("docker", args, { cwd: raiz, stdio, signal });
    let saida = "";
    processo.stdout?.setEncoding("utf8").on("data", trecho => { saida += trecho; });
    processo.once("error", reject);
    processo.once("close", (codigo, sinal) => {
      if (codigo === 0) resolve(saida.trim());
      else reject(new Error(`docker ${args[0]} terminou com ${sinal ?? codigo}.`));
    });
  });
}

const rodar = (args, capturar) => docker(args, interrupcao.signal, capturar);
const compose = (args, capturar) => rodar([...base, ...args], capturar);

async function demonstrarQueda() {
  const saida = await compose(["ps", "-q", "--status", "running", "worker"], true);
  const replicas = saida.split(/\r?\n/);
  assert.equal(replicas.length, 2, "A demo requer duas réplicas ativas.");
  assert.ok(replicas.every(id => /^[a-f0-9]{12,64}$/.test(id)) && replicas[0] !== replicas[1]);
  const [primeira, segunda] = replicas;

  await rodar(["stop", "--timeout", "5", segunda], true);
  const preparacao = await rodar(["exec", primeira, ...verificador, "preparar-queda"], true);
  console.log(preparacao);
  const { lote } = JSON.parse(preparacao);
  await rodar(["kill", "--signal", "SIGKILL", primeira], true);
  await rodar(["start", segunda], true);
  await rodar(["exec", segunda, ...verificador, "verificar-recuperacao", lote]);
}

function interromper() {
  interrupcao.abort();
}

process.once("SIGINT", interromper);
process.once("SIGTERM", interromper);

try {
  await compose(["up", "-d", "--build", "--wait", "--wait-timeout", "60", "--scale", "worker=2"]);
  await compose(["exec", "-T", "worker", ...verificador]);
  await demonstrarQueda();
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
} finally {
  try {
    await docker([...base, "down", "--volumes"]);
  } catch (erro) {
    console.error(erro.message);
    process.exitCode = 1;
  }
  process.off("SIGINT", interromper);
  process.off("SIGTERM", interromper);
}
