import type { DevEnvironmentContext, MergeRequestContext, RepoHints } from "./types.js";
import { truncate } from "./utils.js";

type PromptArgs = {
  scenario: string;
  notes?: string;
  outputPath: string;
  uiRepoHints: RepoHints;
  playwrightRepoHints: RepoHints;
  mrContext: MergeRequestContext;
  playwrightBranch: string;
  playwrightBaseBranch: string;
  devContext?: DevEnvironmentContext;
};

export function buildGenerationPrompt(args: PromptArgs): string {
  const sections = [
    "You are generating a Playwright end-to-end test inside the current repository.",
    "",
    "Goals:",
    "- The current working directory is the Playwright repository. All edits must stay there.",
    "- The UI repository is available as read context only. Use it to understand the feature, components, routes, selectors, and expected flows.",
    "- Inspect the existing Playwright test setup, fixtures, helpers, page objects, and naming conventions before editing anything.",
    `- Create or update the main Playwright spec at \`${args.outputPath}\`.`,
    "- Reuse existing helpers and selectors whenever possible.",
    "- Keep changes minimal and do not commit anything.",
    `- Keep the work aligned to the branch \`${args.playwrightBranch}\`, which is based on \`${args.playwrightBaseBranch}\`.`,
    "- Base your implementation on the Playwright repository conventions first, then the UI repository code, then the MR context and screenshots.",
    "- If the scenario still needs assumptions after reading the repo, make the safest reasonable assumption and mention it in follow_up.",
    "- Return JSON only that matches the requested schema after all edits are complete.",
    "",
    "Scenario:",
    args.scenario,
    "",
    "Notes:",
    args.notes ?? "None provided.",
    "",
    "Dev environment context:",
    formatDevContext(args.devContext),
    "",
    "Playwright repository hints:",
    formatRepoHints(args.playwrightRepoHints),
    "",
    "UI repository hints:",
    formatRepoHints(args.uiRepoHints),
    "",
    "Merge request context:",
    formatMergeRequestContext(args.mrContext),
    "",
    "Execution checklist:",
    "1. Inspect the Playwright configuration and a few existing specs.",
    "2. Inspect the relevant UI components, pages, or helpers touched by the MR and scenario.",
    "3. Write the Playwright test in the requested output path inside the Playwright repository.",
    "4. If there is an obvious lightweight validation command already in the Playwright repository, run it. Otherwise skip validation and mention that in follow_up.",
    "5. Return the final JSON summary.",
  ];

  return sections.join("\n");
}

function formatDevContext(devContext?: DevEnvironmentContext): string {
  if (!devContext) {
    return "- No deployed dev page capture was provided.";
  }

  return [
    `- Requested URL: ${devContext.requestedUrl}`,
    `- Final URL: ${devContext.finalUrl}`,
    `- Page title: ${devContext.pageTitle || "Unknown"}`,
    `- Visible text excerpt: ${truncate(devContext.visibleText || "None extracted.", 1200)}`,
    "- A screenshot of the deployed page is also attached as an input image.",
  ].join("\n");
}

function formatRepoHints(repoHints: RepoHints): string {
  return [
    `- Repo root: ${repoHints.repoRoot}`,
    `- Top level entries: ${repoHints.topLevelEntries.join(", ") || "None detected"}`,
    `- Package name: ${repoHints.packageName ?? "Unknown"}`,
    `- Playwright configs: ${repoHints.playwrightConfigPaths.join(", ") || "None detected"}`,
    `- Test scripts: ${repoHints.testScriptNames.join(", ") || "None detected"}`,
    `- Example specs: ${repoHints.exampleSpecPaths.join(", ") || "None detected"}`,
    `- Docs: ${repoHints.documentationPaths.join(", ") || "None detected"}`,
    `- Component map: ${repoHints.componentMapPath ?? "None detected"}`,
  ].join("\n");
}

function formatMergeRequestContext(mrContext: MergeRequestContext): string {
  const changedFiles = mrContext.changedFiles.slice(0, 20).map((file) => {
    const patchSummary = file.patch
      ? `\n  Patch excerpt:\n${indentBlock(truncate(file.patch, 800))}`
      : "";

    return `- ${file.path} (${file.status})${patchSummary}`;
  });

  return [
    `- Provider: ${mrContext.provider}`,
    `- URL: ${mrContext.url}`,
    `- IID: ${mrContext.iid ?? "Unknown"}`,
    `- Title: ${mrContext.title ?? "Unknown"}`,
    `- Description: ${truncate(mrContext.description ?? "None provided.", 1200)}`,
    `- Source branch: ${mrContext.sourceBranch ?? "Unknown"}`,
    `- Target branch: ${mrContext.targetBranch ?? "Unknown"}`,
    changedFiles.length > 0 ? "- Changed files:\n" + changedFiles.join("\n") : "- Changed files: None available",
  ].join("\n");
}

function indentBlock(value: string): string {
  return value
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
}
