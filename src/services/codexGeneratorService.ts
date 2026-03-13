import { Codex, type FileChangeItem, type ThreadItem } from "@openai/codex-sdk";
import { z } from "zod";

import type { AppConfig } from "../config.js";
import { buildGenerationPrompt } from "../prompts.js";
import type {
  DevEnvironmentContext,
  GenerationResult,
  MergeRequestContext,
  RepoHints,
} from "../types.js";

const generationResultSchema = z.object({
  status: z.enum(["created", "updated", "needs_follow_up"]),
  summary: z.string().min(1),
  output_path: z.string().min(1),
  test_title: z.string().min(1),
  follow_up: z.array(z.string()).default([]),
  changed_files: z.array(z.string()).default([]),
});

const generationOutputSchema = {
  type: "object",
  properties: {
    status: {
      type: "string",
      enum: ["created", "updated", "needs_follow_up"],
    },
    summary: {
      type: "string",
    },
    output_path: {
      type: "string",
    },
    test_title: {
      type: "string",
    },
    follow_up: {
      type: "array",
      items: {
        type: "string",
      },
    },
    changed_files: {
      type: "array",
      items: {
        type: "string",
      },
    },
  },
  required: ["status", "summary", "output_path", "test_title", "follow_up", "changed_files"],
  additionalProperties: false,
} as const;

type GenerateArgs = {
  scenario: string;
  notes?: string;
  outputPath: string;
  screenshotPaths: string[];
  uiRepoHints: RepoHints;
  playwrightRepoHints: RepoHints;
  mrContext: MergeRequestContext;
  playwrightBranch: string;
  devContext?: DevEnvironmentContext;
};

export class CodexGeneratorService {
  private readonly codex: Codex;

  constructor(private readonly config: AppConfig) {
    this.codex = new Codex({
      apiKey: config.openAiApiKey,
    });
  }

  async generate(args: GenerateArgs): Promise<GenerationResult> {
    const thread = this.codex.startThread({
      model: this.config.codexModel,
      modelReasoningEffort: this.config.codexReasoningEffort,
      workingDirectory: this.config.playwrightRepoPath,
      additionalDirectories: [
        this.config.uiRepoPath,
        ...this.config.additionalContextDirs.filter(
          (directory) =>
            directory !== this.config.uiRepoPath &&
            directory !== this.config.playwrightRepoPath,
        ),
      ],
      sandboxMode: "workspace-write",
      networkAccessEnabled: false,
      webSearchEnabled: false,
      approvalPolicy: "never",
    });

    const prompt = buildGenerationPrompt({
      scenario: args.scenario,
      notes: args.notes,
      outputPath: args.outputPath,
      uiRepoHints: args.uiRepoHints,
      playwrightRepoHints: args.playwrightRepoHints,
      mrContext: args.mrContext,
      playwrightBranch: args.playwrightBranch,
      playwrightBaseBranch: this.config.playwrightBaseBranch,
      devContext: args.devContext,
    });

    const turn = await thread.run(
      [
        { type: "text", text: prompt },
        ...args.screenshotPaths.map((path) => ({
          type: "local_image" as const,
          path,
        })),
      ],
      {
        outputSchema: generationOutputSchema,
      },
    );

    const parsed = generationResultSchema.parse(parseJsonResponse(turn.finalResponse));
    const changedFilesFromItems = extractChangedFiles(turn.items);

    return {
      ...parsed,
      changed_files: Array.from(new Set([...parsed.changed_files, ...changedFilesFromItems])),
      codex_thread_id: thread.id ?? undefined,
    };
  }
}

function parseJsonResponse(value: string): unknown {
  const trimmed = value.trim();

  try {
    return JSON.parse(trimmed);
  } catch {
    const fencedMatch = trimmed.match(/```json\s*([\s\S]+?)```/i) ?? trimmed.match(/```\s*([\s\S]+?)```/i);
    if (fencedMatch) {
      return JSON.parse(fencedMatch[1]);
    }

    throw new Error(`Codex returned non-JSON output: ${trimmed.slice(0, 600)}`);
  }
}

function extractChangedFiles(items: ThreadItem[]): string[] {
  return items
    .filter(isCompletedFileChange)
    .flatMap((item) => item.changes.map((change) => change.path));
}

function isCompletedFileChange(item: ThreadItem): item is FileChangeItem {
  return item.type === "file_change" && item.status === "completed";
}
