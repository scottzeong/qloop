import type { AIProviderAdapter, GenerateTextParams, GenerateStructuredOutputParams, EvaluateAnswerParams } from "../types";

/** OpenAI 400 오류가 특정 파라미터를 지원하지 않는다는 뜻인지 */
export function unsupportedParam(errorBody: string, param: string): boolean {
  const t = errorBody.toLowerCase();
  return t.includes(param) && (t.includes("unsupported") || t.includes("not support") || t.includes("only the default"));
}

export class OpenAIProvider implements AIProviderAdapter {
  constructor(
    private apiKey: string,
    private model: string
  ) {}

  private async callAPI(body: Record<string, unknown>): Promise<string> {
    const send = (b: Record<string, unknown>) =>
      fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({ model: this.model, ...b }),
      });
    let response = await send(body);

    // 최신 추론 모델(gpt-5 계열 등)은 temperature 지정을 거부한다 → 빼고 한 번 더
    if (response.status === 400 && "temperature" in body) {
      const err = await response.clone().text();
      if (unsupportedParam(err, "temperature")) {
        const { temperature: _omit, ...rest } = body;
        response = await send(rest);
      }
    }

    if (!response.ok) {
      const err = await response.text();
      if (response.status === 401) throw new Error("Invalid API Key");
      if (response.status === 404) throw new Error("Model not available");
      if (response.status === 429) throw new Error("사용량 한도 초과");
      throw new Error(`Provider API error: ${response.status} – ${err}`);
    }

    const data = (await response.json()) as { choices: Array<{ message: { content: string } }> };
    return data.choices[0]?.message?.content ?? "";
  }

  async generateText(params: GenerateTextParams): Promise<string> {
    const messages: Array<{ role: string; content: string }> = [];
    if (params.systemPrompt) messages.push({ role: "system", content: params.systemPrompt });
    messages.push({ role: "user", content: params.prompt });

    return this.callAPI({
      messages,
      temperature: params.temperature ?? 0.7,
      max_completion_tokens: params.maxTokens ?? 4096,
    });
  }

  async generateStructuredOutput(params: GenerateStructuredOutputParams): Promise<unknown> {
    const messages: Array<{ role: string; content: string }> = [];
    if (params.systemPrompt) messages.push({ role: "system", content: params.systemPrompt });
    messages.push({ role: "user", content: params.prompt });

    const content = await this.callAPI({
      messages,
      response_format: {
        type: "json_schema",
        json_schema: {
          name: params.schema.name,
          strict: params.schema.strict ?? true,
          schema: params.schema.schema,
        },
      },
      temperature: params.temperature ?? 0.3,
      max_completion_tokens: params.maxTokens ?? 8192,
    });

    return JSON.parse(content);
  }

  async evaluateAnswer(params: EvaluateAnswerParams): Promise<string> {
    const systemPrompt = params.rubric
      ? `You are an educational evaluator. Rubric: ${params.rubric}`
      : "You are an educational evaluator. Provide constructive feedback.";

    const userContent = `Question: ${params.question}\nUser Answer: ${params.userAnswer}${
      params.referenceMaterial ? `\nReference: ${params.referenceMaterial}` : ""
    }`;

    return this.generateText({ prompt: userContent, systemPrompt });
  }

  async testConnectionWithDetail(): Promise<import("../types").TestConnectionResult> {
    try {
      const result = await this.callAPI({
        messages: [{ role: "user", content: "Say hello" }],
        max_completion_tokens: 10,
      });
      if (typeof result === "string" && result.length > 0) {
        return { success: true };
      }
      return { success: false, error: "API 응답이 비어있습니다." };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : "알 수 없는 오류" };
    }
  }
}
