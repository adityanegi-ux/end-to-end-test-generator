import path from "node:path";

import dotenv from "dotenv";
import { z } from "zod";

dotenv.config();

const configSchema = z.object({
  OPENAI_API_KEY: z.string().min(1, "OPENAI_API_KEY is required"),
  SLACK_BOT_TOKEN: z.string().min(1, "SLACK_BOT_TOKEN is required"),
  SLACK_APP_TOKEN: z.string().min(1, "SLACK_APP_TOKEN is required"),
  UI_REPO_PATH: z.string().min(1, "UI_REPO_PATH is required"),
  PLAYWRIGHT_REPO_PATH: z.string().min(1, "PLAYWRIGHT_REPO_PATH is required"),
  REPO_CACHE_ROOT: z.string().default("./repo-cache"),
  PLAYWRIGHT_OUTPUT_DIR: z.string().default("tests/e2e/generated"),
  ADDITIONAL_CONTEXT_DIRS: z.string().optional(),
  CODEX_MODEL: z.string().optional(),
  CODEX_REASONING_EFFORT: z
    .enum(["minimal", "low", "medium", "high", "xhigh"])
    .default("medium"),
  GITLAB_TOKEN: z.string().optional(),
  PLAYWRIGHT_BASE_BRANCH: z.string().default("dev"),
  PLAYWRIGHT_REMOTE: z.string().default("origin"),
  PLAYWRIGHT_VERIFY_COMMAND: z.string().optional(),
  DEV_BASE_URL: z.string().optional(),
  DEV_STORAGE_STATE_PATH: z.string().optional(),
  DEV_CAPTURE_TIMEOUT_MS: z.coerce.number().int().positive().default(20_000),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type AppConfig = {
  openAiApiKey: string;
  slackBotToken: string;
  slackAppToken: string;
  uiRepoSource: string;
  uiRepoPath: string;
  playwrightRepoSource: string;
  playwrightRepoPath: string;
  repoCacheRoot: string;
  playwrightOutputDir: string;
  additionalContextDirs: string[];
  codexModel?: string;
  codexReasoningEffort: "minimal" | "low" | "medium" | "high" | "xhigh";
  gitlabToken?: string;
  playwrightBaseBranch: string;
  playwrightRemote: string;
  playwrightVerifyCommand?: string;
  devBaseUrl?: string;
  devStorageStatePath?: string;
  devCaptureTimeoutMs: number;
  logLevel: "debug" | "info" | "warn" | "error";
};

export function loadConfig(): AppConfig {
  const parsed = configSchema.parse(process.env);
  const repoCacheRoot = path.resolve(parsed.REPO_CACHE_ROOT);

  return {
    openAiApiKey: parsed.OPENAI_API_KEY,
    slackBotToken: parsed.SLACK_BOT_TOKEN,
    slackAppToken: parsed.SLACK_APP_TOKEN,
    uiRepoSource: parsed.UI_REPO_PATH,
    uiRepoPath: resolveRepoLocation(parsed.UI_REPO_PATH, repoCacheRoot, "ui"),
    playwrightRepoSource: parsed.PLAYWRIGHT_REPO_PATH,
    playwrightRepoPath: resolveRepoLocation(
      parsed.PLAYWRIGHT_REPO_PATH,
      repoCacheRoot,
      "playwright",
    ),
    repoCacheRoot,
    playwrightOutputDir: parsed.PLAYWRIGHT_OUTPUT_DIR,
    additionalContextDirs: splitDirectories(parsed.ADDITIONAL_CONTEXT_DIRS),
    codexModel: parsed.CODEX_MODEL,
    codexReasoningEffort: parsed.CODEX_REASONING_EFFORT,
    gitlabToken: parsed.GITLAB_TOKEN,
    playwrightBaseBranch: parsed.PLAYWRIGHT_BASE_BRANCH,
    playwrightRemote: parsed.PLAYWRIGHT_REMOTE,
    playwrightVerifyCommand: parsed.PLAYWRIGHT_VERIFY_COMMAND,
    devBaseUrl: parsed.DEV_BASE_URL,
    devStorageStatePath: parsed.DEV_STORAGE_STATE_PATH
      ? path.resolve(parsed.DEV_STORAGE_STATE_PATH)
      : undefined,
    devCaptureTimeoutMs: parsed.DEV_CAPTURE_TIMEOUT_MS,
    logLevel: parsed.LOG_LEVEL,
  };
}

function splitDirectories(value?: string): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => path.resolve(entry));
}

export function isRepoUrl(value: string): boolean {
  return /^(https?:\/\/|ssh:\/\/|git@)/i.test(value);
}

function resolveRepoLocation(
  source: string,
  repoCacheRoot: string,
  label: string,
): string {
  if (!isRepoUrl(source)) {
    return path.resolve(source);
  }

  return path.join(repoCacheRoot, `${label}-${slugifySource(source)}`);
}

function slugifySource(value: string): string {
  return value
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}
