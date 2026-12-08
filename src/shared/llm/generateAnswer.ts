import { getUnoRouterApiKey } from "@/app/product/generate-product/action";
import { localGenerate } from "./localGenerate";
import { modelSaveStatistics } from "./modelStatistics";
import { opencodeGenerate } from "./opencodeGenerate";
import { unoRouterModels } from "./unoRouterModels";

export type LLMUnavailable = {
  unorouter: boolean;
  opencode: boolean;
};

const defaultUnavailable: LLMUnavailable = {
  unorouter: false,
  opencode: false,
};

const isClient = typeof window !== "undefined";
const clientUnavailable: LLMUnavailable = { ...defaultUnavailable };

const getInitialUnavailable = (init?: Partial<LLMUnavailable>): LLMUnavailable => ({
  ...defaultUnavailable,
  ...(isClient ? clientUnavailable : init),
});

const markUnavailable = (state: LLMUnavailable, provider: keyof LLMUnavailable) => {
  state[provider] = true;

  if (isClient) {
    clientUnavailable[provider] = true;
  }
};

export const getLLMUnavailable = (): LLMUnavailable => ({
  ...(isClient ? clientUnavailable : defaultUnavailable),
});

export const mergeLLMUnavailable = (unavailable?: Partial<LLMUnavailable>) => {
  if (!isClient || !unavailable) return;

  Object.assign(clientUnavailable, unavailable);
};

const tryUnoRouter = async <T>(prompt: string, state: LLMUnavailable): Promise<{ answer: T } | null> => {
  const apiKey = await getUnoRouterApiKey().catch(() => "");

  if (!apiKey) {
    markUnavailable(state, "unorouter");
    return null;
  }

  for (const model of unoRouterModels) {
    try {
      const response = await fetch("https://api.unorouter.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "user",
              content: prompt,
            },
          ],
        }),
        signal: AbortSignal.timeout(180000),
      });

      if (!response.ok) {
        throw `status: ${response.status}`;
      }

      const data = await response.json();

      if (Object.hasOwn(data, "error") && typeof data.error.message === "string") {
        throw data.error.message;
      }

      const emptyAnswerErrorText = "не удалось получить ответ";
      const content = data.choices?.[0]?.message?.content ?? "";

      if (typeof content !== "string") throw emptyAnswerErrorText;

      const match = content.match(/\{[\s\S]*\}/);

      if (!match) throw emptyAnswerErrorText;

      const json = JSON.parse(match[0]);

      if (!Object.hasOwn(json, "answer")) throw emptyAnswerErrorText;

      modelSaveStatistics(model, "success-model-statistics");

      return json;
    } catch {
      modelSaveStatistics(model, "error-model-statistics");
    }
  }

  markUnavailable(state, "unorouter");
  return null;
};

const tryOpencode = async <T>(prompt: string, state: LLMUnavailable): Promise<{ answer: T } | null> => {
  try {
    return await opencodeGenerate<T>(prompt);
  } catch {
    markUnavailable(state, "opencode");
    return null;
  }
};

const tryLocal = async <T>(prompt: string): Promise<{ answer: T }> => {
  return localGenerate(prompt);
};

export const generateAnswer = async <T>(
  prompt: string,
  initUnavailable?: Partial<LLMUnavailable>,
): Promise<{ answer: T; unavailable: LLMUnavailable }> => {
  const state = getInitialUnavailable(initUnavailable);

  if (!state.unorouter) {
    const unoRouterAnswer = await tryUnoRouter<T>(prompt, state);

    if (unoRouterAnswer) {
      return { ...unoRouterAnswer, unavailable: { ...state } };
    }
  }

  if (!state.opencode) {
    const opencodeAnswer = await tryOpencode<T>(prompt, state);

    if (opencodeAnswer) {
      return { ...opencodeAnswer, unavailable: { ...state } };
    }
  }

  const localAnswer = await tryLocal<T>(prompt);

  return { ...localAnswer, unavailable: { ...state } };
};
