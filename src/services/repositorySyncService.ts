import { execFile } from "node:child_process";
import { access, constants, mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { type AppConfig, isRepoUrl } from "../config.js";
import { ensureReadableDirectory } from "../utils.js";

const execFileAsync = promisify(execFile);

export class RepositorySyncService {
  constructor(private readonly config: AppConfig) {}

  async assertConfiguredSources(): Promise<void> {
    if (!isRepoUrl(this.config.uiRepoSource)) {
      await ensureReadableDirectory(this.config.uiRepoPath);
    }

    if (!isRepoUrl(this.config.playwrightRepoSource)) {
      await ensureReadableDirectory(this.config.playwrightRepoPath);
    }
  }

  async prepareUiRepository(
    preferredBranch?: string,
    fallbackBranch?: string,
  ): Promise<void> {
    await this.prepareRepository(this.config.uiRepoSource, this.config.uiRepoPath);

    if (!isRepoUrl(this.config.uiRepoSource)) {
      return;
    }

    await this.syncBranch(this.config.uiRepoPath, [preferredBranch, fallbackBranch]);
  }

  async preparePlaywrightRepository(): Promise<void> {
    await this.prepareRepository(
      this.config.playwrightRepoSource,
      this.config.playwrightRepoPath,
    );
  }

  private async prepareRepository(source: string, localPath: string): Promise<void> {
    if (!isRepoUrl(source)) {
      await this.assertGitRepository(localPath);
      return;
    }

    if (!(await this.exists(path.join(localPath, ".git")))) {
      await mkdir(path.dirname(localPath), { recursive: true });
      await this.runGitInParent(["clone", source, localPath], path.dirname(localPath));
      return;
    }

    await this.assertGitRepository(localPath);
  }

  private async syncBranch(
    repoPath: string,
    candidateBranches: Array<string | undefined>,
  ): Promise<void> {
    const branches = candidateBranches.filter((branch): branch is string => Boolean(branch));
    if (branches.length === 0) {
      return;
    }

    await this.ensureCleanWorktree(repoPath);
    await this.runGit(["fetch", "origin"], repoPath);

    for (const branch of branches) {
      const hasRemoteBranch = await this.hasRemoteRef(repoPath, `refs/remotes/origin/${branch}`);
      if (!hasRemoteBranch) {
        continue;
      }

      const hasLocalBranch = await this.hasLocalRef(repoPath, `refs/heads/${branch}`);
      if (hasLocalBranch) {
        await this.runGit(["checkout", branch], repoPath);
        await this.runGit(["pull", "--ff-only", "origin", branch], repoPath);
      } else {
        await this.runGit(["checkout", "-b", branch, "--track", `origin/${branch}`], repoPath);
      }

      return;
    }
  }

  private async assertGitRepository(repoPath: string): Promise<void> {
    await ensureReadableDirectory(repoPath);
    await this.runGit(["rev-parse", "--is-inside-work-tree"], repoPath);
  }

  private async ensureCleanWorktree(repoPath: string): Promise<void> {
    const status = (await this.runGit(["status", "--porcelain"], repoPath)).trim();
    if (!status) {
      return;
    }

    throw new Error(
      `Managed repository at ${repoPath} has uncommitted changes. Please clean it before running the service.`,
    );
  }

  private async hasRemoteRef(repoPath: string, ref: string): Promise<boolean> {
    return this.hasRef(repoPath, ref);
  }

  private async hasLocalRef(repoPath: string, ref: string): Promise<boolean> {
    return this.hasRef(repoPath, ref);
  }

  private async hasRef(repoPath: string, ref: string): Promise<boolean> {
    try {
      await this.runGit(["show-ref", "--verify", "--quiet", ref], repoPath);
      return true;
    } catch {
      return false;
    }
  }

  private async runGit(args: string[], cwd: string): Promise<string> {
    try {
      const result = await execFileAsync("git", args, {
        cwd,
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

      throw new Error(output || `Git command failed in ${cwd}: git ${args.join(" ")}`);
    }
  }

  private async runGitInParent(args: string[], cwd: string): Promise<string> {
    return this.runGit(args, cwd);
  }

  private async exists(targetPath: string): Promise<boolean> {
    try {
      await access(targetPath, constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }
}
