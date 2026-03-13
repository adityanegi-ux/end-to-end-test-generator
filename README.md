# Slack to Playwright Generator Service

This service is intended to run as a hosted internal service.

A Slack user mentions the bot with:

- a GitLab MR URL
- a test scenario
- optional notes
- optional screenshots
- an optional deployed dev URL or dev route

The service then:

1. reads the GitLab MR and its diffs
2. syncs the UI repo and Playwright repo from either local paths or Git URLs
3. reads the UI repo for product context
4. optionally captures a deployed dev page for extra runtime context
5. generates the Playwright test in the Playwright repo
6. optionally verifies it
7. commits and pushes the change back to the Playwright repo

## Runtime model

This service works with two repositories:

- `UI_REPO_PATH`: UI repo source for product context
- `PLAYWRIGHT_REPO_PATH`: Playwright repo source for generation, commit, and push

Each repo source can be either:

- a local absolute path
- a Git URL such as `https://gitlab.example.com/team/repo.git`

If a source is a Git URL, the service clones it into `REPO_CACHE_ROOT` and reuses that managed checkout across requests.

Codex runs with:

- working directory set to the resolved local Playwright repo checkout
- the resolved local UI repo checkout mounted as additional read context
- no web search
- no Codex network access

That keeps the generated files inside the Playwright repo while still giving Codex full local UI context.

## GitLab-only flow

Only GitLab merge request URLs are supported.

Expected format:

```text
@qa-codex
mr: https://gitlab.example.com/team/ui/-/merge_requests/123
scenario: user can open the pricing modal, enter valid values, and save successfully
output: tests/e2e/generated/pricing-modal-save.spec.ts
notes: reuse the authenticated fixture and prefer existing page objects
dev-url: /pricing
```

Screenshots can be attached to the same Slack message. They are downloaded and passed to Codex as local images.

## Repo URL support

`UI_REPO_PATH` and `PLAYWRIGHT_REPO_PATH` now accept either local paths or Git URLs.

Examples:

```env
UI_REPO_PATH=/srv/repos/ui
PLAYWRIGHT_REPO_PATH=/srv/repos/playwright
```

```env
UI_REPO_PATH=https://gitlab.example.com/team/ui.git
PLAYWRIGHT_REPO_PATH=https://gitlab.example.com/team/playwright.git
REPO_CACHE_ROOT=/srv/codex/repo-cache
```

When a Git URL is used:

- the service clones the repo into `REPO_CACHE_ROOT` if needed
- the cached clone is reused on later requests
- the UI repo clone is synced to the MR source branch when possible
- the Playwright repo clone is prepared for generation and push

## Branch behavior

The Playwright repo branch is aligned to the GitLab MR source branch.

- If the branch already exists locally in the Playwright repo, the service checks it out.
- If it exists on the Playwright remote, the service creates a tracking branch.
- If it does not exist yet, the service creates it from `PLAYWRIGHT_BASE_BRANCH`.

By default, `PLAYWRIGHT_BASE_BRANCH=dev`.

After generation, the service stages the resulting changes, creates a commit, and pushes the branch to `PLAYWRIGHT_REMOTE`.

## Deployed dev capture

If your app is already deployed on a dev environment, the service can fetch extra context from there.

How it works:

- the Slack request includes `dev-url:`
- if the value is relative, it is resolved against `DEV_BASE_URL`
- the service opens the page in headless Chromium
- it captures a screenshot, the final URL, the page title, and visible text
- that context is sent to Codex together with the MR info and Slack screenshots

Examples:

```text
dev-url: /pricing
```

```text
dev-url: https://dev.example.com/pricing
```

If the dev environment requires login, point `DEV_STORAGE_STATE_PATH` at a Playwright storage state JSON file so the browser session can reuse an authenticated state.

## Required environment

The hosted service should be started with these environment variables:

```env
OPENAI_API_KEY=
SLACK_BOT_TOKEN=xoxb-your-bot-token
SLACK_APP_TOKEN=xapp-your-app-token
UI_REPO_PATH=/absolute/path/to/your-ui-repo
PLAYWRIGHT_REPO_PATH=/absolute/path/to/your-playwright-repo
REPO_CACHE_ROOT=./repo-cache
PLAYWRIGHT_OUTPUT_DIR=tests/e2e/generated
CODEX_MODEL=
CODEX_REASONING_EFFORT=medium
GITLAB_TOKEN=
PLAYWRIGHT_BASE_BRANCH=dev
PLAYWRIGHT_REMOTE=origin
PLAYWRIGHT_VERIFY_COMMAND=
DEV_BASE_URL=
DEV_STORAGE_STATE_PATH=
DEV_CAPTURE_TIMEOUT_MS=20000
LOG_LEVEL=info
```

Notes:

- `UI_REPO_PATH` and `PLAYWRIGHT_REPO_PATH` can be local paths or Git URLs.
- If a repo source is a Git URL, the service host needs network access and Git credentials for clone, fetch, and push.
- the resolved Playwright working tree should stay clean between requests
- `GITLAB_TOKEN` should have enough access to read MR details and diffs
- the runtime host must have Git credentials configured for pushing to the Playwright repo remote

If you use deployed dev capture, install Chromium on the host once:

```bash
npx playwright install chromium
```

## Slack configuration

Use Socket Mode.

Bot token scopes:

- `app_mentions:read`
- `chat:write`
- `files:read`

App-level token scope:

- `connections:write`

Event subscription:

- `app_mention`

## Verification hook

If `PLAYWRIGHT_VERIFY_COMMAND` is set, it runs inside the resolved local Playwright checkout after generation.

The generated file path is exposed as `$GENERATED_TEST_PATH`.

Example:

```env
PLAYWRIGHT_VERIFY_COMMAND=npx playwright test "$GENERATED_TEST_PATH" --list
```

## What Slack gets back

The Slack thread is updated with:

- generated output path
- test title
- summary from Codex
- dev page capture status
- verification status
- pushed branch
- pushed commit SHA
- Codex thread ID

## Source layout

- `src/index.ts`: Slack orchestration
- `src/services/mrContextService.ts`: GitLab MR reader
- `src/services/repositorySyncService.ts`: clone and sync support for repo URLs
- `src/services/playwrightRepoService.ts`: branch checkout, commit, and push logic
- `src/services/devContextService.ts`: deployed dev browser capture
- `src/services/codexGeneratorService.ts`: Codex SDK integration
- `src/services/repoContextService.ts`: repo scanning for hints
- `src/services/slackFileService.ts`: screenshot download
- `src/prompts.ts`: Codex prompt assembly

## Current assumptions

- the Playwright repo remote already exists and is writable from the service host
- the service should push even if verification reports a failure, so the generated work is still available on the branch
- if you pass a repo URL, the service-managed cache clone is considered safe for automated branch switching
