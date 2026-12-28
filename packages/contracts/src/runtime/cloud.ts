import * as z from "zod/mini";

// A selection identifies an immutable account/provider/model tuple, never a credential.
export const modelId = z.custom<`llm:${string}`>(
  (value) => typeof value === "string" && /^llm:[a-f0-9]{64}$/.test(value),
);
export const coordinator = z.union([
  z.enum(["codex", "claude", "qoder"]),
  modelId,
]);
export type Coordinator = z.infer<typeof coordinator>;
export const providers = {
  OpenAI: "https://api.openai.com/v1/chat/completions",
  Anthropic: "https://api.anthropic.com/v1/messages",
  Gemini:
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  DeepSeek: "https://api.deepseek.com/chat/completions",
  Qwen: "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
  Moonshot: "https://api.moonshot.cn/v1/chat/completions",
  Mistral: "https://api.mistral.ai/v1/chat/completions",
  Groq: "https://api.groq.com/openai/v1/chat/completions",
  xAI: "https://api.x.ai/v1/chat/completions",
  OpenRouter: "https://openrouter.ai/api/v1/chat/completions",
};
export const providerName = z.custom<keyof typeof providers>(
  (v) => typeof v === "string" && Object.hasOwn(providers, v),
);
const model = z.string().check(z.regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,149}$/));
export const modelConfig = z.strictObject({
  provider: providerName,
  model,
  apiKey: z.string().check(z.regex(/^[!-~]{1,1024}$/)),
});
export type ModelConfig = z.infer<typeof modelConfig>;
export const modelSummary = z.object({
  id: modelId,
  provider: providerName,
  model,
});
