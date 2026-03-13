import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { AppConfig } from "../config.js";
import type { PushResult } from "../types.js";
import { ensureReadableDirectory } from "../utils.js";

const execFileAsync = promisify(execFile);

type PreparedBranch = {
  branch: string;
  baseBranch: string;
};

type GitCommandResult = {
  success: boolean;
  stdout: string;
  stderr: string;
};

export class PlaywrightRepoService {
  constructor(private readonly config: AppConfig) {}

  async assertReady(): Promise<void> {
    await ensureReadableDirectory(this.config.playwrightRepoPath);
    await this.runGit(["rev-parse", "--is-inside-work-tree"]);
  }

  async prepareBranch(branch: string): Promise<PreparedBranch> {
    await this.ensureCleanWorktree();
    await this.runGit(["fetch", this.config.playwrightRemote]);

    const hasLocalBranch = await this.hasRef(`refs/heads/${branch}`);
    const hasRemoteBranch = await this.hasRef(
      `refs/remotes/${this.config.playwrightRemote}/${branch}`,
    );

    if (hasLocalBranch) {
      await this.runGit(["checkout", branch]);

      if (hasRemoteBranch) {
        await this.runGit([
          "pull",
          "--ff-only",
          this.config.playwrightRemote,
          branch,
        ]);
      }
    } else if (hasRemoteBranch) {
      await this.runGit([
        "checkout",
        "-b",
        branch,
        "--track",
        `${this.config.playwrightRemote}/${branch}`,
      ]);
    } else {
      await this.runGit([
        "checkout",
        "-b",
        branch,
        `${this.config.playwrightRemote}/${this.config.playwrightBaseBranch}`,
      ]);
    }

    return {
      branch,
      baseBranch: this.config.playwrightBaseBranch,
    };
  }

  async commitAndPush(branch: string, commitMessage: string): Promise<PushResult> {
    const changedFiles = await this.listChangedFiles();

    if (changedFiles.length === 0) {
      return {
        branch,
        baseBranch: this.config.playwrightBaseBranch,
        pushed: false,
        changedFiles: [],
      };
    }

    await this.runGit(["add", "-A"]);
    await this.runGit(["commit", "-m", commitMessage]);

    const commitSha = (await this.runGit(["rev-parse", "HEAD"])).trim();

    await this.runGit([
      "push",
      "-u",
      this.config.playwrightRemote,
      branch,
    ]);

    return {
      branch,
      baseBranch: this.config.playwrightBaseBranch,
      commitMessage,
      commitSha,
      pushed: true,
      changedFiles,
    };
  }

  private async ensureCleanWorktree(): Promise<void> {
    const status = (await this.runGit(["status", "--porcelain"])).trim();
    if (!status) {
      return;
    }

    throw new Error(
      "The Playwright repository has uncommitted changes. Please start from a clean worktree before running the service.",
    );
  }

  private async listChangedFiles(): Promise<string[]> {
    const status = (await this.runGit(["status", "--porcelain"])).trim();
    if (!status) {
      return [];
    }

    return status
      .split("\n")
      .map((line) => line.slice(3).trim())
      .filter(Boolean);
  }

  private async hasRef(ref: string): Promise<boolean> {
    const result = await this.runGitAllowFailure(["show-ref", "--verify", "--quiet", ref]);
    return result.success;
  }

  private async runGit(args: string[]): Promise<string> {
    try {
      const result = await execFileAsync("git", args, {
        cwd: this.config.playwrightRepoPath,
        env: process.env,
        maxBuffer: 1024 * 1024,
      });

      return [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    } catch (error) {
      const execError = error as Error & { stdout?: string; stderr?: string };
      const output = [execError.stdout, execError.stderr, execError.message]
        .filter(Boolean)
        .join("\n")
        .trim();

      throw new Error(output || `Git command failed: git ${args.join(" ")}`);
    }
  }

  private async runGitAllowFailure(args: string[]): Promise<GitCommandResult> {
    try {
      const result = await execFileAsync("git", args, {
        cwd: this.config.playwrightRepoPath,
        env: process.env,
        maxBuffer: 1024 * 1024,
      });

      return {
        success: true,
        stdout: result.stdout.trim(),
        stderr: result.stderr.trim(),
      };
    } catch (error) {
      const execError = error as Error & { stdout?: string; stderr?: string };

      return {
        success: false,
        stdout: execError.stdout?.trim() ?? "",
        stderr: execError.stderr?.trim() ?? "",
      };
    }
  }
}
