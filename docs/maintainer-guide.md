# PRs, Dependabot and tags

This guide is for repository contributors. See the [user guide](user-guide.md) for editor usage and the [CI/CD runbook](ci-cd.md) for infrastructure details.

## Why is the PR template in `.github`?

`.github/pull_request_template.md` is the body template that GitHub fills in when you create a pull request. It uses Markdown and supports a GitHub workflow, so the repository keeps it beside workflows, issue templates and bot configuration in `.github`.

GitHub also supports templates at the repository root or in `docs/`. Moving the file is unnecessary for it to be valid. The repository keeps one copy in `.github` to avoid duplicate templates. Usage documentation lives in `docs/`. See the [official conventions](https://docs.github.com/en/communities/using-templates-to-encourage-useful-issues-and-pull-requests/creating-a-pull-request-template-for-your-repository).

## Change and deployment workflow

1. Update `dev`, create a branch and address one clearly scoped problem.

   ```bash
   git switch dev
   git pull --ff-only
   git switch -c fix/issue-name
   pnpm install --frozen-lockfile
   pnpm dev
   ```

   The repository uses Node 22 from `.nvmrc` and pnpm 10.34.1 from `packageManager` in `package.json`. Run the appropriate checks in [CONTRIBUTING](../CONTRIBUTING.md). Update `pnpm-lock.yaml` when changing dependencies and inspect the generated notices after installation. Keep `.env`, personal Azure configuration and keys out of commits.
2. Commit, push the branch and open a PR into `dev`. Complete the template's three sections. **Change** describes the problem and resulting behavior. **Validation** records the checks you ran. **Risks** explains any data, security, deployment or rollback implications.
3. Wait for five successful jobs covering build and unit tests, browser and PWA tests, secret scanning, infrastructure, and container security and persistence. PR runs intentionally skip **Publish** and **Deploy** because those jobs run only on `main`. Investigate jobs marked as failed. Bot changes require review and the same checks.
4. Merge into `dev` after review. A dev push runs validation only, with no GHCR publication or deployment. After integration checks and a separate promotion review, open a `dev` to `main` PR. CI on `main` checks the promoted changes again, publishes the tested image to GHCR, verifies provenance and deploys the exact digest through Azure OIDC when `DEPLOY_ENABLED=true`. Routine deployment does not require a Git tag.
5. Confirm that **Deploy immutable image to Azure** succeeded. Open `/release.json` on the domain and compare `buildId` with the merge commit. Select the application logo to inspect the open tab's build ID. An older PWA tab may still run an earlier build.

If CI fails, open **Details**, select the failed job and inspect its failed step. For browser tests, download `browser-reports` to inspect screenshots and traces. Read the cause before rerunning. Keep assertions and scans enabled, and avoid blanket retries that hide failures. A `main` build must pass the gates before the pipeline publishes or deploys it.

## Why does Dependabot use `npm` in a pnpm repository?

`package-ecosystem: npm` is Dependabot's configuration name for the JavaScript ecosystem, including npm, Yarn and pnpm. This repository uses `package.json`, the **`pnpm-lock.yaml`** lockfile and **`pnpm install --frozen-lockfile`** in CI. Setting the ecosystem value to `pnpm` would violate Dependabot's schema. See [GitHub's support table](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories).

An external GitHub Action may use npm to build its own code. That upstream tool does not change this workspace's package manager. Use pnpm when updating SyncWrite dependencies and keep `package-lock.json` and `yarn.lock` out of the repository.

## Why does the bot create PRs, and how should you handle them?

The [Dependabot configuration](../.github/dependabot.yml) checks JavaScript dependencies, GitHub Actions and Docker images weekly. The bot proposes changes and cannot merge them into `main` automatically.

- The bot opens up to three routine npm PRs at a time. Tiptap and Hocuspocus each have a dedicated group. Other minor and patch releases share one weekly workspace PR. Security updates stay separate.
- Schedule Tiptap, Hocuspocus, React, Vite, TypeScript, Vitest, ky and TanStack Query major upgrades as migrations. Check Tiptap extensions together, exercise the Hocuspocus server and provider together, and align React, React DOM and both type packages. Upgrade `@vitejs/plugin-react` with a compatible Vite version: plugin 6 requires Vite 8, while this repository uses Vite 6 and plugin 4. Keep the server and test `@types/node` declarations on Node 22 to match `.nvmrc`, CI and production. The [major version filters](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#ignore) apply only to routine version updates.
- Review the lockfile for unrelated changes. Run `pnpm deps:check`, `pnpm install --frozen-lockfile` and `pnpm notices`. The notices file is a generated build artifact and is excluded from Git. Vite regenerates it before serving or building and the published application includes it. Missing license text still fails generation and CI. PR jobs keep read-only repository permissions.
- The root `devDependencies.vite` is the source for `pnpm.overrides.vite: $vite`. Update the root and client Vite declarations together, then regenerate the lockfile. `pnpm deps:check` runs before installation in CI and reports a mismatch directly.
- Minor and patch Actions updates are grouped to reduce PR count. Major upgrades receive separate review. Actions remain pinned by commit SHA.
- The AI image and Python CI stay on Python 3.12. Python feature releases such as 3.12 to 3.15 count as SemVer **minor** updates, so the Docker policy excludes both minor and major upgrades. Patch and digest updates remain enabled. An interpreter migration must align CI with the image, install the locked dependencies, exercise the agent and container, and pass the image vulnerability scan. Python 3.12 receives [upstream security support until October 2028](https://devguide.python.org/versions/).
- Docker continues to track digest updates for Node 22. The bot does not propose automatic Node major upgrades. Container smoke checks require the running Node major to match `.nvmrc`. A runtime upgrade needs coordinated review of `engines`, `.nvmrc`, Dockerfile, CI and compatibility tests.
- A failed PR does not establish that the dependency upgrade caused the failure. Read the failed job and check whether the PR includes fixes already on `main`. For example, a Node 26 PR failed in an undo test that selected a snapshot by time. PR #22 fixed that test, while Node 26 remained outside the supported runtime scope.

An annotated tag's SHA can differ from the SHA of its target commit. When the bot changes only such a SHA, verify the upstream tag object. Two different strings alone do not establish that the code changed. Actions PRs #19 and #21 had this form, and the updates used the target commits directly.

When handling a bot PR, read the diff and upstream changes, check the version scope and run CI before merging. You can combine related updates in one tested PR and close the old PRs with a clear explanation. Keep security alerts, image checks and the lockfile. Avoid disabling the bot just to clear notifications.

## What is a tag?

| Concept | Example | Purpose |
| --- | --- | --- |
| Commit or build SHA | `fce74fc…` | Identifies the source of a build. `/release.json` contains the full value |
| Git tag | `v0.1.0` | Names the commit selected as a release milestone |
| GitHub Release | A release attached to a Git tag | Provides release notes and distribution files. A draft remains unpublished |
| Docker image tag | `ghcr.io/anhnbt05/crdt-collaborative-editor:sha-<full-sha>` | Looks up an image in the registry. It can point to a different digest after a build rerun |
| Image digest | `ghcr.io/anhnbt05/crdt-collaborative-editor@sha256:…` | Identifies the image content exactly. CD deploys this value |
| Docker base tag | `node:22-bookworm-slim` | Selects the runtime's Node and OS family. The repository also pins a digest |
| Document snapshot | An ID in Version history | Identifies a saved copy of document content, independently of the application version |

[v0.1.0](https://github.com/anhnbt05/crdt-collaborative-editor/releases/tag/v0.1.0) is the first OSS/demo release. Its release page and assets record the commit, CI, image digest and verification reports. The application version comes from package metadata. `/release.json` identifies the running build, which can be newer than the release because the demo continues to follow main.

For the next release, finalize the scope and known limitations, update the version, changelog and release notes, then merge and wait for CI/CD. Keep the final commit fixed. Run benchmarks from a clean checkout in an isolated local environment. Verify that the image digest and provenance match the source and prepare assets with checksums in a draft. Create an annotated Git tag at that exact commit, verify the tag and assets, then publish. Keep published tags fixed and use a new version for later changes. A Git tag does not automatically create a Docker tag with the same name. The image digest in the release manifest is the official container identity.
