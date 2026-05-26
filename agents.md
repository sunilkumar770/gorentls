# agents.md — AI Agent Policy for GoRentals

**Project:** GoRentals (gorentls / gorentals-frontend)  
**Owner:** Sunil (solo founder)  
**Purpose of this file:** Define what AI agents (Antigravity, terminal agents, IDE copilots) are allowed to do in this repo, and what they must not do, to keep the project safe, stable, and production-ready.

***

## 1. General Principles

- Agents are **assistants**, not owners. They must not take irreversible actions without explicit intent from the human.
- Agents must favor **read-only analysis** first (linting, static analysis, diffs) before performing write or delete operations.
- All code changes must be:
  - incremental,
  - minimal,
  - and explained in a short summary in commit messages.

***

## 2. Allowed Actions

Agents are allowed to:

- **Read** any file in this repository.
- **Run non-destructive commands**, such as:
  - `git status`, `git diff`, `git log`
  - `npm install`, `npm run dev`, `npm run build`
  - `npx tsc --noEmit`
  - `curl` for hitting local and production endpoints
  - `go install` for dev tools (e.g., Bumblebee)
- **Create or update** developer tooling in `scripts/`, `scratch/`, or `security_scans/`.
- **Run Bumblebee scans** via the approved script:
  - `./scripts/scan_bumblebee.sh project`
- **Propose code changes** via:
  - editing TypeScript/TSX/JS/Java code,
  - editing config files (e.g., `vercel.json`, `.env.example`, `package.json`).

All code changes must be applied to the **current branch only** and must be visible in `git diff` before committing.

***

## 3. Restricted Actions (Need Explicit Human Confirmation)

Agents must **ask for explicit approval** before:

- Running commands that write or delete outside the repo:
  - `rm -rf` outside project,
  - `sudo` anything,
  - editing global system config.
- Changing **environment variables** in deployment services (e.g., Vercel) or CI systems.
- Force-pushing or rewriting git history:
  - `git push --force`
  - `git rebase` on shared branches
- Deleting or renaming core project directories:
  - `src/`, `supabase/`, `.github/`
- Modifying database schema migrations in `supabase/migrations/` unless the task is explicitly “change DB schema”.

When in doubt, agents should:
- prepare the change,
- show the diff,
- ask: “Do you approve applying this change?”.

***

## 4. Forbidden Actions

Agents must **never**:

- Print or hard-code **secrets**:
  - `RAZORPAY_KEY_SECRET`
  - `RAZORPAY_WEBHOOK_SECRET`
  - any Supabase keys beyond the public anon key
- Commit `.env*` files or any file containing secrets.
- Send secrets or tokens in HTTP requests to third-party URLs other than project-configured APIs.
- Introduce new external services or dependencies without a clear reason and explanation.
- Call `DROP` or `TRUNCATE` on production databases.

If an agent discovers a secret in the repo or logs, it must:
- highlight the secret,
- suggest rotation,
- suggest removal from the repo history if applicable.

***

## 5. Bumblebee Integration Policy

**Tool:** Perplexity Bumblebee (read-only supply-chain scanner)

Agents may:

- Install Bumblebee using Go:
  - `go install github.com/perplexityai/bumblebee/cmd/bumblebee@latest`
- Create/update the wrapper script:
  - `scripts/scan_bumblebee.sh`
- Run scans:
  - `./scripts/scan_bumblebee.sh project`
- Save reports to:
  - `security_scans/bumblebee_*.ndjson`

Agents must **not**:

- Modify Bumblebee source code inside `GOPATH` or the module cache.
- Run Bumblebee with flags that execute arbitrary scripts (stick to `scan`).
- Upload scan outputs to external services without explicit permission.

***

## 6. Code Change Guidelines

When agents modify code:

- Keep changes **scoped and small**:
  - prefer 1 logical change per commit (e.g., “replace Render fallback with Supabase in bookings.ts”).
- Use descriptive commit messages:
  - `feat(bookings): replace Render fallback with direct Supabase insert`
  - `chore(config): remove legacy rewrites from vercel.json`
- Always:
  - run `npx tsc --noEmit`,
  - run `npm run build` for significant changes,
  - and mention results in the response.

If tests or build fail, agents should:
- stop,
- show errors,
- propose fixes,
- avoid committing until fixed.

***

## 7. Security & Auth Expectations

Agents must enforce:

- **Auth checks** on any new server actions:
  - use session context,
  - verify user roles and ownership where applicable.
- **RLS-compatible patterns**:
  - don’t bypass Supabase RLS via client-side service-role keys,
  - server-only secrets stay on the server.
- **Safe Razorpay usage**:
  - all Razorpay calls must be server-side,
  - all HMAC verification must match Razorpay docs,
  - never expose API or webhook secrets in any client-exposed file.

***

## 8. How to Run Security & Quality Checks

Preferred checks agents should use:

- Type safety: `npx tsc --noEmit`
- Build check: `npm run build`
- Security scan: `./scripts/scan_bumblebee.sh project`
- Linting (if configured): `npm run lint`

Agents should include **exact commands and outcomes** in their summaries.

***

## 9. Human-in-the-loop Rules

- For any destructive or irreversible change (schema change, large refactor, secret rotation, force push), agents must:
  - present a plan,
  - wait for explicit “yes, do it” from the human.
- For everything else, small scoped changes are allowed, but must be visible in `git diff` and documented in the assistant’s message.
