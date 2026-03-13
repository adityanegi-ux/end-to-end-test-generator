import type { ParsedSlackRequest } from "./types.js";
import { stripSlackMentions } from "./utils.js";

const FIELD_ALIASES: Record<string, keyof ParsedSlackRequest | "ignore"> = {
  mr: "mrUrl",
  "merge request": "mrUrl",
  pr: "mrUrl",
  scenario: "scenario",
  notes: "notes",
  output: "requestedOutputPath",
  path: "requestedOutputPath",
  url: "devUrl",
  page: "devUrl",
  preview: "devUrl",
  "dev url": "devUrl",
  test: "ignore",
};

export function parseSlackRequest(text: string): ParsedSlackRequest {
  const normalizedText = stripSlackMentions(text);
  const lines = normalizedText
    .split(/\r?\n/)
    .map((line) => line.trimEnd());

  const scenarioLines: string[] = [];
  const notesLines: string[] = [];
  let mrUrl: string | undefined;
  let requestedOutputPath: string | undefined;
  let devUrl: string | undefined;
  let currentField: "scenario" | "notes" | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (currentField === "scenario") {
        scenarioLines.push("");
      } else if (currentField === "notes") {
        notesLines.push("");
      }

      continue;
    }

    const fieldMatch = line.match(/^([a-zA-Z][a-zA-Z\s_-]{1,30}):\s*(.*)$/);
    if (fieldMatch) {
      const fieldKey = fieldMatch[1].toLowerCase().replace(/[_-]+/g, " ");
      const mappedField = FIELD_ALIASES[fieldKey];
      const value = fieldMatch[2].trim();

      if (mappedField === "mrUrl") {
        mrUrl = value || mrUrl;
        currentField = null;
        continue;
      }

      if (mappedField === "requestedOutputPath") {
        requestedOutputPath = value || requestedOutputPath;
        currentField = null;
        continue;
      }

      if (mappedField === "devUrl") {
        devUrl = value || devUrl;
        currentField = null;
        continue;
      }

      if (mappedField === "scenario") {
        scenarioLines.push(value);
        currentField = "scenario";
        continue;
      }

      if (mappedField === "notes") {
        notesLines.push(value);
        currentField = "notes";
        continue;
      }
    }

    if (!mrUrl) {
      const embeddedUrl = findFirstUrl(line);
      if (embeddedUrl) {
        mrUrl = embeddedUrl;
        const withoutUrl = line.replace(embeddedUrl, "").trim();
        if (withoutUrl) {
          scenarioLines.push(withoutUrl);
          currentField = "scenario";
        }
        continue;
      }
    }

    if (currentField === "notes") {
      notesLines.push(line);
    } else {
      scenarioLines.push(line);
      currentField = "scenario";
    }
  }

  const scenario = scenarioLines.join("\n").trim();
  const notes = notesLines.join("\n").trim() || undefined;

  if (!scenario) {
    throw new Error(
      "Please include a scenario. Example: `scenario: user can submit the checkout form successfully`.",
    );
  }

  return {
    rawText: text,
    mrUrl,
    scenario,
    notes,
    requestedOutputPath,
    devUrl,
  };
}

function findFirstUrl(value: string): string | undefined {
  const match = value.match(/https?:\/\/\S+/);
  return match?.[0];
}
