import type { AppConfig } from "../config.js";
import type { MergeRequestContext, MergeRequestFile, MergeRequestProvider } from "../types.js";

type FetchOptions = {
  headers?: Record<string, string>;
};

type GitLabMergeRequestResponse = {
  iid?: number;
  title?: string;
  description?: string;
  source_branch?: string;
  target_branch?: string;
  changes?: Array<{
    old_path?: string;
    new_path?: string;
    diff?: string;
    deleted_file?: boolean;
    new_file?: boolean;
  }>;
};

export class MergeRequestContextService {
  constructor(private readonly config: AppConfig) {}

  async fetchContext(mrUrl: string): Promise<MergeRequestContext> {
    const provider = detectProvider(mrUrl);

    if (provider === "gitlab") {
      return this.fetchGitLabMergeRequest(mrUrl);
    }

    throw new Error("Only GitLab merge request URLs are supported.");
  }

  private async fetchGitLabMergeRequest(mrUrl: string): Promise<MergeRequestContext> {
    const url = new URL(mrUrl);
    const normalizedPath = url.pathname.replace(/\/+$/, "");
    const match = normalizedPath.match(/^(.*)\/-\/merge_requests\/(\d+)$/);

    if (!match) {
      throw new Error("Unsupported GitLab merge request URL format.");
    }

    const projectPath = match[1].replace(/^\//, "");
    const mergeRequestId = match[2];
    const apiUrl = `https://${url.hostname}/api/v4/projects/${encodeURIComponent(projectPath)}/merge_requests/${mergeRequestId}/changes`;

    const headers = this.config.gitlabToken
      ? {
          "PRIVATE-TOKEN": this.config.gitlabToken,
        }
      : undefined;

    const response = await this.fetchJson<GitLabMergeRequestResponse>(apiUrl, { headers });

    return {
      provider: "gitlab",
      url: mrUrl,
      iid: response.iid ? String(response.iid) : mergeRequestId,
      title: response.title,
      description: response.description,
      sourceBranch: response.source_branch,
      targetBranch: response.target_branch,
      changedFiles: (response.changes ?? []).map(mapGitLabChange),
    };
  }

  private async fetchJson<T>(url: string, options: FetchOptions = {}): Promise<T> {
    const response = await fetch(url, {
      headers: options.headers,
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(
        `Failed to fetch merge request context (${response.status} ${response.statusText}): ${errorBody.slice(0, 400)}`,
      );
    }

    return (await response.json()) as T;
  }
}

function detectProvider(mrUrl: string): MergeRequestProvider {
  try {
    const url = new URL(mrUrl);

    if (/\/-\/merge_requests\//.test(url.pathname)) {
      return "gitlab";
    }
  } catch {
    return "unknown";
  }

  return "unknown";
}

function mapGitLabChange(change: NonNullable<GitLabMergeRequestResponse["changes"]>[number]): MergeRequestFile {
  const status = change.deleted_file
    ? "removed"
    : change.new_file
      ? "added"
      : "modified";

  return {
    path: change.new_path ?? change.old_path ?? "unknown-file",
    status,
    patch: change.diff,
  };
}
