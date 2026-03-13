export type MergeRequestProvider = "gitlab" | "unknown";

export type ParsedSlackRequest = {
  rawText: string;
  mrUrl?: string;
  scenario: string;
  notes?: string;
  requestedOutputPath?: string;
  devUrl?: string;
};

export type MergeRequestFile = {
  path: string;
  status: string;
  patch?: string;
};

export type MergeRequestContext = {
  provider: MergeRequestProvider;
  url: string;
  iid?: string;
  title?: string;
  description?: string;
  sourceBranch?: string;
  targetBranch?: string;
  changedFiles: MergeRequestFile[];
};

export type RepoHints = {
  repoRoot: string;
  topLevelEntries: string[];
  packageName?: string;
  playwrightConfigPaths: string[];
  testScriptNames: string[];
  exampleSpecPaths: string[];
  documentationPaths: string[];
  componentMapPath?: string;
};

export type DownloadedImage = {
  name: string;
  mimeType?: string;
  localPath: string;
};

export type DownloadedImages = {
  tempDir: string;
  files: DownloadedImage[];
};

export type DevEnvironmentContext = {
  requestedUrl: string;
  finalUrl: string;
  pageTitle: string;
  visibleText: string;
  screenshotPath: string;
};

export type DevEnvironmentCapture = {
  tempDir: string;
  context: DevEnvironmentContext;
};

export type GenerationStatus = "created" | "updated" | "needs_follow_up";

export type VerificationResult = {
  command: string;
  success: boolean;
  output: string;
};

export type PushResult = {
  branch: string;
  baseBranch: string;
  commitMessage?: string;
  commitSha?: string;
  pushed: boolean;
  changedFiles: string[];
};

export type GenerationResult = {
  status: GenerationStatus;
  summary: string;
  output_path: string;
  test_title: string;
  follow_up: string[];
  changed_files: string[];
  codex_thread_id?: string;
  verification?: VerificationResult | null;
  push?: PushResult | null;
};
