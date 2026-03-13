import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { chromium } from "playwright";

import type { AppConfig } from "../config.js";
import type { DevEnvironmentCapture } from "../types.js";
import { truncate } from "../utils.js";

export class DevContextService {
  constructor(private readonly config: AppConfig) {}

  async capture(requestedUrl: string): Promise<DevEnvironmentCapture> {
    const resolvedUrl = resolveDevUrl(requestedUrl, this.config.devBaseUrl);
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "codex-dev-context-"));
    const screenshotPath = path.join(tempDir, "dev-page.png");
    const htmlPath = path.join(tempDir, "dev-page.html");

    const browser = await chromium.launch({ headless: true });

    try {
      const context = await browser.newContext({
        storageState: this.config.devStorageStatePath,
        ignoreHTTPSErrors: true,
      });
      const page = await context.newPage();

      await page.goto(resolvedUrl, {
        waitUntil: "networkidle",
        timeout: this.config.devCaptureTimeoutMs,
      });

      await page.screenshot({ path: screenshotPath, fullPage: true });
      await writeFile(htmlPath, await page.content(), "utf8");

      const finalUrl = page.url();
      const pageTitle = await page.title();
      const visibleText = truncate(
        await page.locator("body").innerText().catch(async () => page.content()),
        4000,
      );

      await context.close();

      return {
        tempDir,
        context: {
          requestedUrl,
          finalUrl,
          pageTitle,
          visibleText,
          screenshotPath,
        },
      };
    } finally {
      await browser.close();
    }
  }
}

function resolveDevUrl(requestedUrl: string, baseUrl?: string): string {
  try {
    return new URL(requestedUrl).toString();
  } catch {
    if (!baseUrl) {
      throw new Error(
        "The request included a relative dev URL, but DEV_BASE_URL is not configured.",
      );
    }

    return new URL(requestedUrl, baseUrl).toString();
  }
}
