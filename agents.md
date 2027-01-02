# 📟 CarGPT Collaboration Manual: Human & AI Agent Protocols

This file serves as the primary coordination point between **The User** and **The AI Assistant**. It defines how we collaborate, the rules we follow, and the internal agent architecture that powers CarGPT.

## 🛠️ Mandatory Project Rules (Assistant Protocols)

These rules are strictly enforced for the AI Assistant (me) and have been previously verified by the user.

1.  **Automation**: After every code modification or task completion, automatically invoke subagents:
    - `@code-reviewer`: Review changes for quality and standards
    - `@docs-auditor`: Ensure documentation, swagger.json, and changelog.md are synchronized
2.  **Windows Command Format**: All local commands (e.g., `dir`, `copy`, `del`) MUST strictly use Windows format (PowerShell/CMD).
3.  **Language Consistency**: Project documentation, code comments, and commit messages must be written in **Plain English**. The human/agent conversation (assistant responses, questions, and status updates) must be written in **Italian**, regardless of the language of the user's input.
4.  **Agentic Best Practices**:
    - Use **Structured Outputs** (Zod) for all internal agent interactions.
    - Maintain **Langfuse Tracing** for all AI operations.
    - Implement **Retries** for transient external service failures.
5.  **Commit Message Standard**: Every commit MUST follow the [Conventional Commits](https://www.conventionalcommits.org/) specification — `<type>(optional scope): <description>` with no trailing period. Valid types: `feat`, `fix`, `docs`, `style`, `refactor`, `test`, `chore`, `perf`, `build`, `ci`. This is enforced by the `commit-msg` hook (`scripts/validate-commit.mjs`); non-conventional messages are rejected. Git-generated messages are exempt: merge commits (`Merge branch ...` / `Merge remote-tracking branch ...`), `Revert "..."` commits and comment-only subjects (`# ...`).

    **How the check and the hooks are split (issue #249).** `scripts/validate-commit.mjs` first applies a deterministic format check (allowed type, non-empty description, no trailing period, subject ≤ 100 characters) that blocks the commit. It then runs an optional grammar/typo pass through the local Ollama model (`ministral-3:3b`): that pass is **advisory only** — it prints warnings and never blocks, because the model is non-deterministic and used to reject valid messages. The AI pass is skipped when Ollama is unavailable or when `COMMIT_MSG_SKIP_AI=1` is set. Keep the subject short and standalone; put `Closes #N` in the PR body rather than in the message.
    - **`.husky/commit-msg`** validates the message only.
    - **`.husky/pre-push`** runs `npm run lint` and `npm run test:unit` (the server and web vitest suites — fast feedback, ~1-2 minutes).
    - **CI** (`.github/workflows/test.yml`) runs lint, the vitest suites once with the coverage check (`test:coverage`, server + web) and e2e — nothing heavy runs on every commit any more.
    - `git commit --no-verify` skips the message check and is only for genuinely broken hook setups.

6.  **Test Coverage Floor (user rule)**: automated test coverage MUST stay at **80% or above** in every metric for both workspaces (`statements`, `branches`, `functions`, `lines`), checked with `npm run test:coverage`. The Vitest configs enforce higher floors today — server 93% lines / 90% functions / 84% branches / 93% statements, web 93% / 93% / 84% / 93% — so a change must add or update tests rather than let any metric fall under 80% (or under the configured floor). Coverage is checked in CI (`.github/workflows/test.yml`); it is not part of the pre-push hook, so run `npm run test:coverage` yourself before opening a PR that touches executable code.
7.  **Dedicated Git Worktree per Session (user rule)**: every session MUST work in its own git worktree, not in the shared main checkout, so concurrent sessions never overwrite, stage or commit each other's uncommitted changes. Create it from `main` (or the target branch) with `git worktree add -b <branch> D:/PROJECTS/carGPT-wt/<task> <base>` (or `../carGPT-wt/<task>` on Linux/macOS), do all edits, commits and test runs inside that worktree, and remove it (`git worktree remove <path>`) after the branch is merged. The main checkout is reserved for the human user; an agent session may only inspect it read-only (`git status`, `git log`, reading files) before creating its own worktree. Never stage or commit files you did not change yourself. When a worktree runs the Docker stack, isolate its compose project, host ports and volumes as described in [Developing with Docker across multiple PRs](#4-developing-with-docker-across-multiple-prs).

8.  **Release on Feature Merge (user rule)**: whenever a feature PR is merged into `main`, cut a new release instead of leaving the change in `[Unreleased]`. Promote the `[Unreleased]` section of `CHANGELOG.md` to `[vX.Y] - YYYY-MM-DD` (minor bump for `feat`, patch bump for `fix`/`docs`-only follow-ups) in its own worktree/PR, merge it, then create an annotated tag `vX.Y` on the merge commit, push the tag and publish the GitHub release (`gh release create vX.Y --title "<short theme>" --notes-file ...`) using the `[vX.Y]` changelog section as release notes. Always leave an empty `[Unreleased]` section at the top of `CHANGELOG.md` after a release.

---

## 🏗️ Internal Agent Architecture

To collaborate effectively, it's important to understand the specialized agents working "under the hood" of the application.

### 1. The Orchestrator (`AIService`)
- **Role**: Pipeline Manager. Coordinates the hand-off between specialized agents.
- **Protocol**: Orchestrates: Intent → Suggestion → Elaboration → Translation → Vision → Judge.

### 2. The Specialized Pipeline
| Agent | Persona | Goal |
| :--- | :--- | :--- |
| **Intent** | Researcher | Extract structured constraints and map markets (e.g., `it` -> `ITA`). |
| **Suggestion** | Specialist | Find up to 3 real-world cars matching the intent (Anti-hallucination).|
| **Elaboration** | Journalist | Enlarge data with technical specs and property formatting. |
| **Vision** | Verifier | Uses vision models to filter and verify car image contents. |
| **Translation** | Localizer | Localizes results while protecting "identity" fields (`make`, `model`, `year`). |
| **Judge** | Auditor | Critically evaluates the final bundle acting as the User (Score 0-100). |

### 3. Client Interaction Agent (`CarSearchService`)
- **Role**: Interface Bridge. Manages session context and input validation on the frontend.

---

## 🔄 How We Collaborate

### 1. Shared Understanding
The Assistant should always refer to this `agents.md` to ensure it follows the latest architectural patterns and project rules. The development process currently experiments with several AI tools and models simultaneously, each on the tasks it handles best, with a strong preference for running small models locally; cloud models remain optional for tasks that benefit from extra reasoning or quality.

### 2. Feedback Loops
- The **Judge Agent** provides automated feedback on the LLM flow.
- The **User** provides the ultimate feedback via chat or refinement requests.
- The Assistant uses these signals to iterate on prompt templates or service logic.

### 3. Pipeline Observability
We use **Langfuse** as our shared "brain dump" to debug agent collaborations. Every step in the pipeline is a Trace/Span that we can analyze together.

### 4. Developing with Docker across multiple PRs

The full stack (`web`, `server`, `ollama`, `langfuse`, `db`, optional `seq`) is defined in `docker-compose.yml` with the multi-stage `Dockerfile` (`server` and `web` targets) and `apps/web/nginx.conf`. Two PRs/worktrees can run their own stack at the same time, as long as each one has its own compose project name, host ports and volumes.

**Default host ports**

| Service | Default host port | Compose variable |
| :--- | ---: | :--- |
| Web (nginx) | 5173 | `WEB_PORT` |
| Server API | 3001 | `SERVER_PORT` |
| Langfuse | 3002 | `LANGFUSE_PORT` |
| PostgreSQL | 5432 | `DB_PORT` |
| Seq | 5341 | `SEQ_PORT` |

**Workflow for two parallel PRs**

1. Create one worktree per PR following rule 7 (for example `../carGPT-wt/pr-a` and `../carGPT-wt/pr-b`).
2. In each worktree choose a unique compose project name and, for the second and later stacks, different host ports. Put these values in a **git-ignored root `.env`** (never commit it) or pass them as environment variables:

   ```bash
   # PR A worktree: defaults, dedicated project name
   COMPOSE_PROJECT_NAME=cargpt-pr-a docker compose up -d --build

   # PR B worktree: separate project, ports and volumes
   COMPOSE_PROJECT_NAME=cargpt-pr-b \
   WEB_PORT=5174 SERVER_PORT=3011 LANGFUSE_PORT=3003 DB_PORT=5433 SEQ_PORT=5342 \
     docker compose up -d --build
   ```

   Alternatively write the variables into the worktree's root `.env` (compose reads it automatically for interpolation):

   ```dotenv
   COMPOSE_PROJECT_NAME=cargpt-pr-b
   WEB_PORT=5174
   SERVER_PORT=3011
   LANGFUSE_PORT=3003
   DB_PORT=5433
   SEQ_PORT=5342
   ```

   A different `COMPOSE_PROJECT_NAME` gives the PR its own network, containers and named volumes (`pgdata`, `ollama_data`), so the two stacks do not share databases or cached models.
3. Each stack serves on its own URLs: PR A at `http://localhost:5173`, PR B at `http://localhost:5174`; the server's `ALLOWED_ORIGINS` follows `WEB_PORT` automatically. Internal service-to-service URLs (`server:3001`, `langfuse:3000`, `ollama:11434`, `db:5432`, `seq:80`) stay unchanged.
4. Build only what changed when iterating (`docker compose -p <project> build server web`, `docker compose -p <project> up -d server web`). Langfuse data and Ollama downloads live in the project's volumes; on first run create a Langfuse project/API key in the UI at `http://localhost:<LANGFUSE_PORT>` and write `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` to the local `apps/server/.env` (compose already overrides `LANGFUSE_BASE_URL` to the internal `http://langfuse:3000`).
5. Stop a stack with `docker compose -p <project> down` (keeps volumes) and use `... down -v` only when you explicitly want to wipe its database and Ollama data.

**Credentials and secrets**

- `apps/server/.env` (and the root `.env` used for compose interpolation) are git-ignored: never commit API keys, Langfuse keys or the Ollama identity. They are supplied at runtime through `env_file` / compose interpolation and are excluded from build contexts by `.dockerignore`.
- Ollama Cloud authentication is stored in the `ollama_data` volume. Sign in once per new project volume with `docker compose -p <project> exec ollama ollama signin` (or reuse the host's existing identity locally, without copying it into the repository). Local models are pulled into the same volume with `ollama pull <model>`.
- A PR that only changes application code can keep using the default ports if the other stack is stopped; if both must run concurrently, follow the port isolation above.

---

## 📂 Specialized Rules
For detailed development standards, refer to the component-specific rules:
- **Server**: [apps/server/agents.md](file:///d:/PROJECTS/carGPT/apps/server/agents.md)
- **Web**: [apps/web/agents.md](file:///d:/PROJECTS/carGPT/apps/web/agents.md)

---

## 🤖 OpenCode Subagents (Automation)

This project uses specialized subagents for automated workflows. See [.opencode/agents/](file:///d:/PROJECTS/carGPT/.opencode/agents/) for agent definitions.

### Available Subagents

| Agent | Scope | Purpose |
| :--- | :--- | :--- |
| **@project-manager** | Root | Task coordination across apps |
| **@code-reviewer** | Root | Code quality enforcement |
| **@docs-auditor** | Root | Documentation sync |
| **@ai-pipeline-specialist** | Server | LLM/structured outputs |
| **@api-contracts** | Server | REST/Swagger |
| **@di-architect** | Server | Inversify DI compliance |
| **@react-patterns** | Web | React 19 composition |
| **@design-guardian** | Web | Chakra UI/glassmorphism |
| **@state-architect** | Web | Service/repository patterns |

### Automation Rules

After every code modification or task completion, automatically invoke these subagents:

1. **@code-reviewer** - Review changes for quality and standards
2. **@docs-auditor** - Ensure documentation, swagger.json, and changelog.md are synchronized

### Agent Delegation Guidelines

- **Server tasks** → Delegate to: @ai-pipeline-specialist, @api-contracts, @di-architect
- **Web tasks** → Delegate to: @react-patterns, @design-guardian, @state-architect
- **Complex features** → Delegate to: @project-manager for coordination
