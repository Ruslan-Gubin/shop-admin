"use server";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const getOpencodeModels = async (): Promise<string[]> => {
  const { stdout } = await execFileAsync("opencode", ["models"], {
    timeout: 30000,
    maxBuffer: 2 * 1024 * 1024,
  });

  const models = stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("opencode/"));

  if (!models.length) {
    throw "Не найдены модели OpenCode";
  }

  return models;
};

const extractAnswerJson = (text: string) => {
  const emptyAnswerErrorText = "не удалось получить ответ от OpenCode";
  const match = text.match(/\{[\s\S]*\}/);

  if (!match) {
    throw emptyAnswerErrorText;
  }

  const json = JSON.parse(match[0]);

  if (!Object.hasOwn(json, "answer")) {
    throw emptyAnswerErrorText;
  }

  return json;
};

const runOpencode = async (prompt: string, model: string): Promise<string> => {
  const { stdout } = await execFileAsync(
    "opencode",
    ["run", prompt, "-m", model, "--format", "json", "--auto"],
    {
      timeout: 120000,
      maxBuffer: 10 * 1024 * 1024,
    },
  );

  const lines = stdout.trim().split("\n").filter(Boolean);
  let result = "";

  for (const line of lines) {
    try {
      const event = JSON.parse(line);

      if (event.type === "text" && typeof event.part?.text === "string") {
        result = event.part.text;
      }
    } catch {
      continue;
    }
  }

  if (!result) {
    throw "OpenCode вернул пустой ответ";
  }

  return result;
};

export const opencodeGenerate = async <T>(prompt: string): Promise<{ answer: T }> => {
  const models = await getOpencodeModels();
  let lastError: unknown;

  for (const model of models) {
    try {
      const text = await runOpencode(prompt, model);

      const json = extractAnswerJson(text);

      return json as { answer: T };
    } catch (error) {
      lastError = error;
    }
  }

  const message = lastError instanceof Error ? lastError.message : String(lastError);

  throw `Запрос к OpenCode завершился с ошибкой: ${message}`;
};
