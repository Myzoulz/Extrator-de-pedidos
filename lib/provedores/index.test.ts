import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("getProvedor", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("seleciona Gemini quando LLM_PROVIDER está ausente", async () => {
    vi.stubEnv("LLM_PROVIDER", undefined);
    const { getProvedor } = await import("./index");

    expect(getProvedor().nome).toBe("gemini");
  });

  it("seleciona Anthropic quando LLM_PROVIDER é explícito", async () => {
    vi.stubEnv("LLM_PROVIDER", "anthropic");
    const { getProvedor } = await import("./index");

    expect(getProvedor().nome).toBe("anthropic");
  });
});
