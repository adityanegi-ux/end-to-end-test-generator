import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type { WebClient } from "@slack/web-api";

import type { DownloadedImages } from "../types.js";

type SlackFileLike = {
  id?: string;
  name?: string;
  mimetype?: string;
  url_private?: string;
  url_private_download?: string;
};

export class SlackFileService {
  constructor(
    private readonly client: WebClient,
    private readonly botToken: string,
  ) {}

  async downloadImages(files: SlackFileLike[] | undefined): Promise<DownloadedImages | null> {
    const imageCandidates = (files ?? []).filter((file) => file.mimetype?.startsWith("image/"));

    if (imageCandidates.length === 0) {
      return null;
    }

    const tempDir = await mkdtemp(path.join(os.tmpdir(), "codex-e2e-"));
    await mkdir(tempDir, { recursive: true });

    const downloadedFiles = [];
    for (const file of imageCandidates) {
      const hydratedFile = await this.hydrateFile(file);
      const downloadUrl = hydratedFile.url_private_download ?? hydratedFile.url_private;

      if (!downloadUrl) {
        continue;
      }

      const response = await fetch(downloadUrl, {
        headers: {
          Authorization: `Bearer ${this.botToken}`,
        },
        signal: AbortSignal.timeout(15_000),
      });

      if (!response.ok) {
        throw new Error(`Failed to download Slack file ${hydratedFile.name ?? hydratedFile.id ?? "unknown"}.`);
      }

      const fileBuffer = Buffer.from(await response.arrayBuffer());
      const fileName = sanitizeFileName(hydratedFile.name ?? `${hydratedFile.id ?? "image"}.png`);
      const localPath = path.join(tempDir, fileName);

      await writeFile(localPath, fileBuffer);

      downloadedFiles.push({
        name: fileName,
        mimeType: hydratedFile.mimetype,
        localPath,
      });
    }

    return {
      tempDir,
      files: downloadedFiles,
    };
  }

  private async hydrateFile(file: SlackFileLike): Promise<SlackFileLike> {
    if (file.url_private || file.url_private_download) {
      return file;
    }

    if (!file.id) {
      return file;
    }

    const response = await this.client.files.info({ file: file.id });
    return {
      id: response.file?.id,
      name: response.file?.name,
      mimetype: response.file?.mimetype,
      url_private: response.file?.url_private,
      url_private_download: response.file?.url_private_download,
    };
  }
}

function sanitizeFileName(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "_");
}
