import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

import type { RepoHints } from "../types.js";
import { ensureReadableDirectory } from "../utils.js";

const PLAYWRIGHT_CONFIG_CANDIDATES = [
  "playwright.config.ts",
  "playwright.config.js",
  "playwright.config.mjs",
  "playwright.config.cjs",
];

const DOC_CANDIDATES = [
  "README.md",
  "component-map.md",
  "docs/testing.md",
  "docs/e2e.md",
  "docs/playwright.md",
];

const WALK_IGNORE = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
]);

export class RepoContextService {
  constructor(private readonly repoRoot: string) {}

  async assertReady(): Promise<void> {
    await ensureReadableDirectory(this.repoRoot);
  }

  async collectHints(): Promise<RepoHints> {
    const [topLevelEntries, packageInfo, playwrightConfigPaths, documentationPaths, exampleSpecPaths] =
      await Promise.all([
        this.listTopLevelEntries(),
        this.readPackageInfo(),
        this.findPresentPaths(PLAYWRIGHT_CONFIG_CANDIDATES),
        this.findPresentPaths(DOC_CANDIDATES),
        this.findExampleSpecs(),
      ]);

    return {
      repoRoot: this.repoRoot,
      topLevelEntries,
      packageName: packageInfo.packageName,
      playwrightConfigPaths,
      testScriptNames: packageInfo.testScriptNames,
      exampleSpecPaths,
      documentationPaths,
      componentMapPath: documentationPaths.find((entry) => entry.endsWith("component-map.md")),
    };
  }

  private async listTopLevelEntries(): Promise<string[]> {
    const entries = await readdir(this.repoRoot, { withFileTypes: true });

    return entries
      .filter((entry) => !entry.name.startsWith("."))
      .map((entry) => entry.name)
      .sort()
      .slice(0, 20);
  }

  private async readPackageInfo(): Promise<{
    packageName?: string;
    testScriptNames: string[];
  }> {
    const packageJsonPath = path.join(this.repoRoot, "package.json");

    try {
      const raw = await readFile(packageJsonPath, "utf8");
      const parsed = JSON.parse(raw) as {
        name?: string;
        scripts?: Record<string, string>;
      };

      const testScriptNames = Object.keys(parsed.scripts ?? {}).filter((key) =>
        /(test|playwright|e2e)/i.test(key),
      );

      return {
        packageName: parsed.name,
        testScriptNames,
      };
    } catch {
      return {
        testScriptNames: [],
      };
    }
  }

  private async findPresentPaths(relativePaths: string[]): Promise<string[]> {
    const matches = await Promise.all(
      relativePaths.map(async (relativePath) => {
        const absolutePath = path.join(this.repoRoot, relativePath);

        try {
          await readFile(absolutePath, "utf8");
          return relativePath;
        } catch {
          return null;
        }
      }),
    );

    return matches.filter((value): value is string => Boolean(value));
  }

  private async findExampleSpecs(): Promise<string[]> {
    const results: string[] = [];
    const queue: Array<{ absolutePath: string; relativePath: string; depth: number }> = [
      { absolutePath: this.repoRoot, relativePath: "", depth: 0 },
    ];

    while (queue.length > 0 && results.length < 8) {
      const current = queue.shift();
      if (!current) {
        break;
      }

      const entries = await readdir(current.absolutePath, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name.startsWith(".") || WALK_IGNORE.has(entry.name)) {
          continue;
        }

        const absolutePath = path.join(current.absolutePath, entry.name);
        const relativePath = path.posix.join(current.relativePath, entry.name);

        if (entry.isDirectory() && current.depth < 4) {
          if (/(test|tests|e2e|playwright|spec)/i.test(entry.name)) {
            queue.unshift({
              absolutePath,
              relativePath,
              depth: current.depth + 1,
            });
          } else {
            queue.push({
              absolutePath,
              relativePath,
              depth: current.depth + 1,
            });
          }
          continue;
        }

        if (entry.isFile() && /\.(spec|test)\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          results.push(relativePath);
        }

        if (results.length >= 8) {
          break;
        }
      }
    }

    return results;
  }
}
