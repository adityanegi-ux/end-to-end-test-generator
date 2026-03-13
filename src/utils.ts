import { execFile } from "node:child_process";
import { access, constants } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import type { VerificationResult } from "./types.js";

const execFileAsync = promisify(execFile);

export function stripSlackMentions(text: string): string {
  return text.replace(/<@[^>]+>/g, " ").trim();
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, Math.max(0, maxLength - 3))}...`;
}

export function buildDefaultOutputPath(
  baseDir: string,
  scenario: string,
  mrUrl?: string,
): string {
  const mrToken = extractReviewId(mrUrl);
  const scenarioSlug = slugify(scenario) || "generated-test";
  const fileName = `${mrToken ? `${mrToken}-` : ""}${scenarioSlug}.spec.ts`;

  return path.posix.join(baseDir.replace(/\\/g, "/"), fileName);
}

export function resolveRepoRelativePath(
  repoRoot: string,
  requestedPath: string,
): string {
  const absolutePath = path.resolve(repoRoot, requestedPath);
  const relativePath = path.relative(repoRoot, absolutePath);

  if (
    relativePath.startsWith("..") ||
    path.isAbsolute(relativePath) ||
    relativePath.length === 0
  ) {
    throw new Error("Requested output path must stay inside PLAYWRIGHT_REPO_PATH.");
  }

  return relativePath.replace(/\\/g, "/");
}

export function buildCommitMessage(scenario: string, mrUrl: string): string {
  const mrReference = extractReviewId(mrUrl);
  const scenarioSummary = truncate(scenario.replace(/\s+/g, " ").trim(), 72);

  return `test(e2e): ${scenarioSummary}${mrReference ? ` [${mrReference}]` : ""}`;
}

export async function ensureReadableDirectory(directoryPath: string): Promise<void> {
  await access(directoryPath, constants.R_OK);
}

export async function runVerificationCommand(
  command: string | undefined,
  repoRoot: string,
  outputPath: string,
): Promise<VerificationResult | null> {
  if (!command) {
    return null;
  }

  try {
    const result = await execFileAsync("/bin/zsh", ["-lc", command], {
      cwd: repoRoot,
      env: {
        ...process.env,
        GENERATED_TEST_PATH: outputPath,
      },
      maxBuffer: 1024 * 1024,
    });

    return {
      command,
      success: true,
      output: truncate(
        [result.stdout, result.stderr].filter(Boolean).join("\n").trim() || "No output.",
        3000,
      ),
    };
  } catch (error) {
    const execError = error as Error & { stdout?: string; stderr?: string };
    const output = [execError.stdout, execError.stderr, execError.message]
      .filter(Boolean)
      .join("\n")
      .trim();

    return {
      command,
      success: false,
      output: truncate(output || String(error), 3000),
    };
  }
}

function extractReviewId(mrUrl?: string): string | null {
  if (!mrUrl) {
    return null;
  }

  const match = mrUrl.match(/\/merge_requests\/(\d+)(?:\/)?$/);
  if (!match) {
    return null;
  }

  return `mr-${match[1]}`;
}
