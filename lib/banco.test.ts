import { afterEach, describe, expect, it, vi } from "vitest";
import { acessarBanco, encerrarBanco } from "./banco";

const { criarPool, encerrarPool } = vi.hoisted(() => ({ criarPool: vi.fn(), encerrarPool: vi.fn() }));

vi.mock("pg", () => ({
  Pool: class {
    on = vi.fn();
    end = encerrarPool;

    constructor(opcoes: unknown) {
      criarPool(opcoes);
    }
  },
}));

describe("acessarBanco", () => {
  afterEach(async () => {
    await encerrarBanco();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("usa DATABASE_URL e reutiliza o pool nas consultas seguintes", () => {
    const url = "postgresql://extrator@127.0.0.1:5433/extrator";
    vi.stubEnv("DATABASE_URL", url);

    expect(acessarBanco()).toBe(acessarBanco());
    expect(criarPool).toHaveBeenCalledExactlyOnceWith({ connectionString: url, connectionTimeoutMillis: 5000 });
  });

  it("delega a configuração ao pg quando o contêiner fornece PGHOST", () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("PGHOST", "postgres");

    acessarBanco();

    expect(criarPool).toHaveBeenCalledExactlyOnceWith({ connectionString: undefined, connectionTimeoutMillis: 5000 });
  });

  it("rejeita uma conexão sem configuração", () => {
    vi.stubEnv("DATABASE_URL", undefined);
    vi.stubEnv("PGHOST", undefined);

    expect(acessarBanco).toThrow("Configure DATABASE_URL ou PGHOST");
    expect(criarPool).not.toHaveBeenCalled();
  });
});
