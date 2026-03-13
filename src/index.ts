import { rm } from "node:fs/promises";

import { App } from "@slack/bolt";

import { loadConfig } from "./config.js";
import { parseSlackRequest } from "./parseSlackRequest.js";
import { CodexGeneratorService } from "./services/codexGeneratorService.js";
import { DevContextService } from "./services/devContextService.js";
import { MergeRequestContextService } from "./services/mrContextService.js";
import { PlaywrightRepoService } from "./services/playwrightRepoService.js";
import { RepositorySyncService } from "./services/repositorySyncService.js";
import { RepoContextService } from "./services/repoContextService.js";
import { SlackFileService } from "./services/slackFileService.js";
import type {
  DevEnvironmentCapture,
  DownloadedImages,
  GenerationResult,
  MergeRequestContext,
} from "./types.js";
import {
  buildDefaultOutputPath,
  buildCommitMessage,
  resolveRepoRelativePath,
  runVerificationCommand,
  truncate,
} from "./utils.js";

type AppMentionEventLike = {
  text?: string;
  ts: string;
  thread_ts?: string;
  channel: string;
  files?: Array<{
    id?: string;
    name?: string;
    mimetype?: string;
    url_private?: string;
    url_private_download?: string;
  }>;
};

const config = loadConfig();
const repositorySyncService = new RepositorySyncService(config);
const mergeRequestContextService = new MergeRequestContextService(config);
const codexGeneratorService = new CodexGeneratorService(config);
const devContextService = new DevContextService(config);

await repositorySyncService.assertConfiguredSources();

const app = new App({
  token: config.slackBotToken,
  appToken: config.slackAppToken,
  socketMode: true,
});

const slackFileService = new SlackFileService(app.client, config.slackBotToken);

app.event("app_mention", async ({ event, client, logger }) => {
  const mentionEvent = event as AppMentionEventLike;
  const threadTs = mentionEvent.thread_ts ?? mentionEvent.ts;
  const channel = mentionEvent.channel;
  let downloadedImages: DownloadedImages | null = null;
  let devCapture: DevEnvironmentCapture | null = null;

  try {
    const parsedRequest = parseSlackRequest(mentionEvent.text ?? "");
    const mrUrl = requireGitLabMergeRequest(parsedRequest.mrUrl);
    const mrContext = await mergeRequestContextService.fetchContext(mrUrl);
    await repositorySyncService.prepareUiRepository(
      mrContext.sourceBranch,
      mrContext.targetBranch,
    );
    await repositorySyncService.preparePlaywrightRepository();

    const uiRepoContextService = new RepoContextService(config.uiRepoPath);
    const playwrightRepoContextService = new RepoContextService(config.playwrightRepoPath);
    const playwrightRepoService = new PlaywrightRepoService(config);

    await Promise.all([
      uiRepoContextService.assertReady(),
      playwrightRepoContextService.assertReady(),
      playwrightRepoService.assertReady(),
    ]);

    const playwrightBranch = mrContext.sourceBranch ?? `mr-${mrContext.iid ?? "generated"}`;
    const branchContext = await playwrightRepoService.prepareBranch(playwrightBranch);
    const outputPath = resolveRepoRelativePath(
      config.playwrightRepoPath,
      parsedRequest.requestedOutputPath ??
        buildDefaultOutputPath(
          config.playwrightOutputDir,
          parsedRequest.scenario,
          mrUrl,
        ),
    );

    await client.chat.postMessage({
      channel,
      thread_ts: threadTs,
      text: buildKickoffMessage(
        parsedRequest.scenario,
        outputPath,
        mrUrl,
        branchContext.branch,
        branchContext.baseBranch,
      ),
    });

    const [uiRepoHints, playwrightRepoHints] = await Promise.all([
      uiRepoContextService.collectHints(),
      playwrightRepoContextService.collectHints(),
    ]);

    downloadedImages = await slackFileService.downloadImages(mentionEvent.files);
    if (parsedRequest.devUrl) {
      devCapture = await devContextService.capture(parsedRequest.devUrl);
    }

    const generation = await codexGeneratorService.generate({
      scenario: parsedRequest.scenario,
      notes: parsedRequest.notes,
      outputPath,
      screenshotPaths: [
        ...(downloadedImages?.files.map((file) => file.localPath) ?? []),
        ...(devCapture ? [devCapture.context.screenshotPath] : []),
      ],
      uiRepoHints,
      playwrightRepoHints,
      mrContext,
      playwrightBranch: branchContext.branch,
      devContext: devCapture?.context,
    });

    generation.verification = await runVerificationCommand(
      config.playwrightVerifyCommand,
      config.playwrightRepoPath,
      generation.output_path,
    );

    generation.push = await playwrightRepoService.commitAndPush(
      branchContext.branch,
      buildCommitMessage(parsedRequest.scenario, mrUrl),
    );

    await client.chat.postMessage({
      channel,
      thread_ts: threadTs,
      text: buildCompletionMessage(
        generation,
        mrContext,
        downloadedImages?.files.length ?? 0,
        devCapture?.context.finalUrl,
      ),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(message);

    await client.chat.postMessage({
      channel,
      thread_ts: threadTs,
      text: [
        "I couldn't generate the Playwright test for this request.",
        truncate(message, 1000),
        "",
        "Expected format:",
        "`scenario: user can save the profile form`",
        "`mr: https://gitlab.example.com/group/ui/-/merge_requests/123`",
        "`output: tests/e2e/generated/profile-save.spec.ts`",
      ].join("\n"),
    });
  } finally {
    if (downloadedImages?.tempDir) {
      await rm(downloadedImages.tempDir, { recursive: true, force: true });
    }

    if (devCapture?.tempDir) {
      await rm(devCapture.tempDir, { recursive: true, force: true });
    }
  }
});

await app.start();

console.log(
  `Slack Codex E2E generator is running with UI source ${config.uiRepoSource} -> ${config.uiRepoPath} and Playwright source ${config.playwrightRepoSource} -> ${config.playwrightRepoPath}`,
);

function requireGitLabMergeRequest(mrUrl?: string): string {
  if (!mrUrl) {
    throw new Error("A GitLab merge request URL is required for this workflow.");
  }

  if (!/\/-\/merge_requests\/\d+\/?$/.test(mrUrl)) {
    throw new Error("Only GitLab merge request URLs are supported.");
  }

  return mrUrl;
}

function buildKickoffMessage(
  scenario: string,
  outputPath: string,
  mrUrl: string,
  branch: string,
  baseBranch: string,
): string {
  return [
    "Starting Playwright test generation.",
    `Scenario: ${truncate(scenario, 240)}`,
    `Output path: \`${outputPath}\``,
    `MR: ${mrUrl}`,
    `Playwright branch: \`${branch}\` (base \`${baseBranch}\`)`,
  ].join("\n");
}

function buildCompletionMessage(
  generation: GenerationResult,
  mrContext: MergeRequestContext,
  imageCount: number,
  devUrl?: string,
): string {
  const lines = [
    `Playwright test ${generation.status === "updated" ? "updated" : generation.status === "created" ? "created" : "prepared with follow-up needed"}.`,
    `Output path: \`${generation.output_path}\``,
    `Test title: ${generation.test_title}`,
    `Summary: ${truncate(generation.summary, 500)}`,
    `Screenshots used: ${imageCount}`,
    devUrl ? `Dev page captured: ${devUrl}` : "Dev page captured: no",
    `MR provider: ${mrContext.provider}`,
    generation.changed_files.length > 0
      ? `Changed files: ${generation.changed_files.map((entry) => `\`${entry}\``).join(", ")}`
      : "Changed files: none reported",
  ];

  if (generation.follow_up.length > 0) {
    lines.push(`Follow-up: ${generation.follow_up.map((entry) => `- ${entry}`).join(" ")}`);
  }

  if (generation.verification) {
    lines.push(
      `Verification: ${generation.verification.success ? "passed" : "failed"} via \`${generation.verification.command}\``,
    );
    lines.push(`Verification output: ${truncate(generation.verification.output, 800)}`);
  } else {
    lines.push("Verification: skipped");
  }

  if (generation.push) {
    lines.push(
      generation.push.pushed
        ? `Push: branch \`${generation.push.branch}\` pushed with commit \`${generation.push.commitSha?.slice(0, 8) ?? "unknown"}\``
        : `Push: no new commit was created on branch \`${generation.push.branch}\``,
    );
  }

  if (generation.codex_thread_id) {
    lines.push(`Codex thread: \`${generation.codex_thread_id}\``);
  }

  return lines.join("\n");
}
