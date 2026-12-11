import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenAIProvider, unsupportedParam } from "./openaiProvider";

const ok = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 });
const bad = (message: string) => new Response(JSON.stringify({ error: { message, param: "temperature", code: "unsupported_value" } }), { status: 400 });

afterEach(() => vi.unstubAllGlobals());

describe("OpenAIProvider — 최신 모델 호환", () => {
  it("recognises an unsupported-temperature error", () => {
    expect(unsupportedParam("Unsupported value: 'temperature' does not support 0.7 with this model. Only the default (1) value is supported.", "temperature")).toBe(true);
    expect(unsupportedParam("Rate limit", "temperature")).toBe(false);
  });

  it("retries once without temperature when the model rejects it", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(bad("Unsupported value: 'temperature' does not support 0.7 with this model.")).mockResolvedValueOnce(ok("안녕"));
    vi.stubGlobal("fetch", fetchMock);
    const text = await new OpenAIProvider("k", "gpt-5.4").generateText({ prompt: "hi" });
    expect(text).toBe("안녕");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).temperature).toBe(0.7);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).not.toHaveProperty("temperature");
  });
});
