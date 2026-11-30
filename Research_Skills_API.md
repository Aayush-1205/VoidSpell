### 1. Executive Summary

Building a zero-dependency Node.js 20+ CLI to search, preview, and download agent skills without a backend server or mandatory user tokens is feasible. **ClawHub `clawhub.ai`)** offers the most complete, officially documented public read API `GET /api/v1/search`, `GET /api/v1/download`) requiring no authentication, with generous IP rate limits (3,000 reads/min) and explicit third-party catalog reuse terms. **[skills.sh](http://skills.sh)** powers `npx skills find` via an unauthenticated `GET [https://skills.sh/api/search](https://skills.sh/api/search)` endpoint, though its official `/api/v1` endpoints require a Vercel OIDC token or private API key. **GitHub Code Search** cannot be used without a token, though GitHub's Trees/Contents APIs work unauthenticated at 60 req/hr for direct repo browsing. For a v1 CLI, combine **ClawHub API v1** (primary search/download) with **[skills.sh](http://skills.sh) `/api/search**` + **GitHub Git Trees / Raw URLs** (fallback/resolution), and treat missing licences as "All Rights Reserved" (view-only, warn before saving).

---

### 2. Comparison of Investigated Sources

| Source | Public API | Official Support | Token Needed | Rate Limit | Search | Download Method | Licence Data | Terms Risk |

| --- | --- | --- | --- | --- | --- | --- | --- | --- |

| **1. [skills.sh](http://skills.sh)** | Yes `/api/v1/*` & `/api/search`) | `/api/v1` Yes; `/api/search` Internal | `/api/v1`: Yes; `/api/search`: No | Per-IP (exact numbers undocumented) | Fuzzy keyword `?q=&limit=`) | `/api/download/...` JSON snapshot or GitHub clone/tree | Not in search JSON; in repo/frontmatter | **Low** (caching & reasonable API use explicitly allowed) |

| **2. vercel-labs/skills** | CLI/Lib `npx skills`) | Open-source CLI (Apache/MIT) | Optional `GITHUB_TOKEN`) | Inherits [skills.sh](http://skills.sh) & GitHub limits | Calls `skills.sh/api/search` | `skills.sh/api/download` fast-path + `git clone` | Reads `SKILL.md` frontmatter | **Low** (open-source CLI; telemetry opt-out) |

| **3. vercel-labs/agent-skills** | Static Discovery Index | Official Repo & GitHub Releases | No (public GitHub) | GitHub Raw/Release CDN limits | Client-side over `index.json` | Release artifacts or GitHub raw/tree | Repo-level & `SKILL.md` frontmatter | **Low** |

| **4. anthropics/skills** | None (GitHub Repo) | Official Repo | No (60 req/hr API) | 60 req/hr unauth GitHub API | Client-side over Git Trees API | GitHub Trees + `raw.githubusercontent.com` | Mixed (open-source + source-available `LICENSE.txt`) | **Medium** (per-folder proprietary `LICENSE.txt` files) |

| **5. GitHub REST API** | Yes `api.github.com`) | Official | Search: **Yes**; Trees/Contents: No | Search: 10/min (auth); Core: 60/hr unauth, 5,000/hr auth | `/search/code` (auth required) | `/git/trees/:sha?recursive=1` + Raw URLs | Repo `license` SPDX object | **Low** |

| **6. [agentskills.io](http://agentskills.io)** | Spec & `/.well-known/skills/index.json` | Open Standard | No | Host-dependent | Client-side over `index.json` | HTTP GET per file listed in `index.json` | Optional `license` frontmatter field | **Low** |

| **7. shadcn registry** | Yes `registry.json` schema) | Official UI Schema | No (for public registries) | Host-dependent | Client-side over `registry.json` | JSON payload with inline file contents | Not standardized in root schema | **Low** (UI components, not agent skills) |

| **8a. ClawHub `clawhub.ai`)** | Yes `/api/v1/*`) | Official (OpenAPI at `/api/v1/openapi.json`) | **No** for public read/download | 3,000 reads/min & 1,200 downloads/min per IP | `GET /api/v1/search?q=...` | `GET /api/v1/download` (ZIP or GitHub handoff) | Skill license rules + metadata | **Low** (explicitly permits third-party catalogs) |

| **8b. SkillsMP `skillsmp.com`)** | Yes `/api/v1/skills/search`) | Official | **Yes** `Authorization: Bearer sk_live_...`) | Unknown (not found) | `GET /api/v1/skills/search` | GitHub repository links | Unknown | **Medium** (requires user API key) |

| **8c. Skills Directory `skillsdirectory.com`)** | Yes (MCP / REST) | Official | **Yes** `Authorization: Bearer ...`) | Unknown (not found) | `search_skills` tool/API | GitHub source references | Unknown | **Medium** (requires API key) |

| **8d. Smithery `smithery.ai`)** | Yes `smithery.run` / API) | Official | Scoped tokens for private/write | Unknown (not found) | Registry browsing API | Registry bundle / GitHub | Unknown | **Unknown** |

| **8e. Tessl `tessl.io`)** | Web Registry `tessl.io/registry`) | Commercial/Public Registry | Unknown | Unknown (not found) | Web search `tessl.io/registry/skills`) | CLI / Registry packages | Unknown | **Unknown** |

---

### 3. Detailed Investigation by Source (Checked: 2026-11-28)

#### Source 1: [skills.sh](http://skills.sh)

* **A. Access:**

* *Official v1 API:* Base URL `[https://www.skills.sh/api/v1](https://www.skills.sh/api/v1)` (or `[https://skills.sh/api/v1](https://skills.sh/api/v1)`). Endpoints include `GET /api/v1/skills` (leaderboard pagination), `GET /api/v1/skills/search`, and `GET /api/v1/skills/audit/{source}/{skill}` (DOCUMENTED: [[https://www.skills.sh/docs/api](https://www.skills.sh/docs/api)](https://www.skills.sh/docs/api](https://www.skills.sh/docs/api))).

* *Internal CLI Search API:* `GET [https://skills.sh/api/search?q=](https://skills.sh/api/search?q=)<query>&limit=<number>` (IN SOURCE CODE: [[https://github.com/vercel-labs/skills/blob/main/src/find.ts](https://github.com/vercel-labs/skills/blob/main/src/find.ts)](https://github.com/vercel-labs/skills/blob/main/src/find.ts](https://github.com/vercel-labs/skills/blob/main/src/find.ts)) ; OBSERVED: [[https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825)](https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825))).

* *Internal Snapshot Download API:* `GET [https://www.skills.sh/api/download/](https://www.skills.sh/api/download/)<owner>/<repo>/<skill>` (IN SOURCE CODE: [[https://github.com/vercel-labs/skills/blob/main/src/blob.ts](https://github.com/vercel-labs/skills/blob/main/src/blob.ts)](https://github.com/vercel-labs/skills/blob/main/src/blob.ts](https://github.com/vercel-labs/skills/blob/main/src/blob.ts)) ; OBSERVED: [[https://github.com/vercel-labs/skills/issues/2516](https://github.com/vercel-labs/skills/issues/2516)](https://github.com/vercel-labs/skills/issues/2516](https://github.com/vercel-labs/skills/issues/2516))).

* *Example response* `/api/search?q=sequenzy&limit=50`*):*

```json

{"query":"sequenzy","searchType":"fuzzy","skills":[],"count":0}

```

(OBSERVED: [[https://github.com/vercel-labs/skills/issues/1363](https://github.com/vercel-labs/skills/issues/1363)](https://github.com/vercel-labs/skills/issues/1363](https://github.com/vercel-labs/skills/issues/1363))). Populated items contain `id`, `slug`, `name`, `source` `owner/repo`), and `installs` (OBSERVED: [[https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825)](https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825)) , [[https://pkg.go.dev/github.com/specledger/specledger/pkg/cli/skills](https://pkg.go.dev/github.com/specledger/specledger/pkg/cli/skills)](https://pkg.go.dev/github.com/specledger/specledger/pkg/cli/skills](https://pkg.go.dev/github.com/specledger/specledger/pkg/cli/skills))).

* **B. Status:** `/api/v1/*` is documented and official ([[https://www.skills.sh/docs/api](https://www.skills.sh/docs/api)](https://www.skills.sh/docs/api](https://www.skills.sh/docs/api))), whereas `/api/search` and `/api/download` are undocumented internal endpoints used by `npx skills` and subject to change (OBSERVED: [[https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825)](https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825))).

* **C. Sign-in:** `/api/v1/skills` and `/api/v1/skills/search` return `401 authentication_required` without a Vercel OIDC token or manually requested API key (DOCUMENTED: [[https://www.skills.sh/docs/api](https://www.skills.sh/docs/api)](https://www.skills.sh/docs/api](https://www.skills.sh/docs/api)) ; OBSERVED: [[https://github.com/vercel-labs/skills/issues/1369](https://github.com/vercel-labs/skills/issues/1369)](https://github.com/vercel-labs/skills/issues/1369](https://github.com/vercel-labs/skills/issues/1369))). `/api/v1/skills/audit/{source}/{skill}`, `/api/search`, and `/api/download` work **without a token** (OBSERVED: [[https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825)](https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825)) , [[https://github.com/vercel-labs/skills/issues/2516](https://github.com/vercel-labs/skills/issues/2516)](https://github.com/vercel-labs/skills/issues/2516](https://github.com/vercel-labs/skills/issues/2516))).

* **D. Limits:** Rate-limited per IP; exact numeric thresholds and required headers are not published in the terms or docs (DOCUMENTED: [[https://www.skills.sh/terms](https://www.skills.sh/terms)](https://www.skills.sh/terms](https://www.skills.sh/terms))).

* **E. Terms:** Explicitly permits third-party querying and caching (DOCUMENTED: [[https://www.skills.sh/terms](https://www.skills.sh/terms)](https://www.skills.sh/terms](https://www.skills.sh/terms))):

> "Reasonable use, including caching results on your own infrastructure, is encouraged and not restricted."

> "Skills shown in the directory are the property of their authors and distributed under the licenses present in the source repositories. We do not own, host, or relicense skill content."

* **F. Data:** Available via `/api/search`: `id`, `slug`, `name`, `source` (repository `owner/repo`), `installs` (OBSERVED: [[https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825)](https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825))). Security audit status is available via `/api/v1/skills/audit/{source}/{skill}` (Gen Agent Trust Hub, Socket, Snyk) (OBSERVED: [[https://github.com/vercel-labs/skills/issues/1552](https://github.com/vercel-labs/skills/issues/1552)](https://github.com/vercel-labs/skills/issues/1552](https://github.com/vercel-labs/skills/issues/1552)) , [[https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825)](https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825))). Folder path, commit SHA, stars, and licence are **not** returned by `/api/search` (UNKNOWN / Not found in search payload).

* **G. Download:** `/api/download/<owner>/<repo>/<skill>` returns a JSON object containing the pre-built skill file tree (e.g., `SKILL.md` and subfiles) for allowlisted owners `vercel`, `vercel-labs`, `heygen-com`, `remotion-dev`) (IN SOURCE CODE: [[https://github.com/vercel-labs/skills/blob/main/src/blob.ts](https://github.com/vercel-labs/skills/blob/main/src/blob.ts)](https://github.com/vercel-labs/skills/blob/main/src/blob.ts](https://github.com/vercel-labs/skills/blob/main/src/blob.ts)) ; OBSERVED: [[https://github.com/vercel-labs/skills/issues/2453](https://github.com/vercel-labs/skills/issues/2453)](https://github.com/vercel-labs/skills/issues/2453](https://github.com/vercel-labs/skills/issues/2453))). Otherwise, clients resolve the `source` repo on GitHub.

* **H. Safety:** Automated security audits from Gen Agent Trust Hub, Socket, and Snyk are surfaced on skill pages and `/api/v1/skills/audit/{source}/{skill}` (DOCUMENTED: [[https://www.skills.sh/docs](https://www.skills.sh/docs)](https://www.skills.sh/docs](https://www.skills.sh/docs)) ; OBSERVED: [[https://github.com/vercel-labs/skills/issues/1552](https://github.com/vercel-labs/skills/issues/1552)](https://github.com/vercel-labs/skills/issues/1552](https://github.com/vercel-labs/skills/issues/1552))). Takedowns and security reports go through `security.vercel.com` and the contact page (DOCUMENTED: [[https://www.skills.sh/docs](https://www.skills.sh/docs)](https://www.skills.sh/docs](https://www.skills.sh/docs)) , [[https://www.skills.sh/terms](https://www.skills.sh/terms)](https://www.skills.sh/terms](https://www.skills.sh/terms))).

* **I. Privacy:** `skills.sh` collects anonymous install counts from the `skills` CLI (DOCUMENTED: [[https://www.skills.sh/docs](https://www.skills.sh/docs)](https://www.skills.sh/docs](https://www.skills.sh/docs))).

* **J. Stability:** Active; owned/operated by Vercel `vercel-labs/skills`, `security.vercel.com`) (DOCUMENTED: [[https://www.skills.sh/docs](https://www.skills.sh/docs)](https://www.skills.sh/docs](https://www.skills.sh/docs))). Note: `/api/search` has known indexing lag where valid public repos have detail pages `200 OK`) before appearing in search (OBSERVED: [[https://github.com/vercel-labs/skills/issues/1402](https://github.com/vercel-labs/skills/issues/1402)](https://github.com/vercel-labs/skills/issues/1402](https://github.com/vercel-labs/skills/issues/1402))).

---

#### Source 2: `skills` npm package `vercel-labs/skills`)

* **A–C. Access, Status, Sign-in:** Open-source CLI `npx skills`) requiring Node.js 22.20+ (DOCUMENTED: [[https://github.com/vercel-labs/skills](https://github.com/vercel-labs/skills)](https://github.com/vercel-labs/skills](https://github.com/vercel-labs/skills))). Exports programmatic JS API `import { installSkills } from 'skills'` (DOCUMENTED: [[https://github.com/vercel-labs/skills](https://github.com/vercel-labs/skills)](https://github.com/vercel-labs/skills](https://github.com/vercel-labs/skills))). Works without tokens for public repos; optionally reads `GITHUB_TOKEN` / `GH_TOKEN` or falls back to `gh` CLI (DOCUMENTED: [[https://github.com/vercel-labs/skills/blob/main/docs/commands.md](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)](https://github.com/vercel-labs/skills/blob/main/docs/commands.md](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)) , [[https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md](https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md)](https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md](https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md))).

* **D–F. Limits, Terms, Data:** Inherits `skills.sh` and GitHub limits. Parses `SKILL.md` YAML frontmatter `name`, `description`, `internal`, etc.) and computes SHA-256 `computedHash` in `skills-lock.json` v2 (DOCUMENTED: [[https://github.com/vercel-labs/skills](https://github.com/vercel-labs/skills)](https://github.com/vercel-labs/skills](https://github.com/vercel-labs/skills))).

* **G. Download (How `npx skills find` and `npx skills add` work):**

* `npx skills find <query>` sends an unauthenticated GET request to `${SKILLS_API_URL || '[https://skills.sh](https://skills.sh)'}/api/search?q=<query>&limit=...` (IN SOURCE CODE: [[https://github.com/vercel-labs/skills/blob/main/src/find.ts](https://github.com/vercel-labs/skills/blob/main/src/find.ts)](https://github.com/vercel-labs/skills/blob/main/src/find.ts](https://github.com/vercel-labs/skills/blob/main/src/find.ts)) ; OBSERVED: [[https://github.com/vercel-labs/skills/issues/686](https://github.com/vercel-labs/skills/issues/686)](https://github.com/vercel-labs/skills/issues/686](https://github.com/vercel-labs/skills/issues/686)) , [[https://github.com/vercel-labs/skills/issues/9.3.4](https://www.google.com/search?q=https://github.com/vercel-labs/skills/issues/9.3.4)](https://github.com/vercel-labs/skills/issues/9.3.4](https://www.google.com/search?q=https://github.com/vercel-labs/skills/issues/9.3.4))).

* `npx skills add` checks the blob fast-path `src/blob.ts` -> `[https://skills.sh/api/download/](https://skills.sh/api/download/)<owner>/<repo>/<skill>`) for allowlisted owners, or clones the Git repository `git clone` / `gh repo clone`) and uses GitHub's Git Trees API `src/skill-lock.ts`) to resolve folder hashes (IN SOURCE CODE: [[https://github.com/vercel-labs/skills/blob/main/src/add.ts](https://github.com/vercel-labs/skills/blob/main/src/add.ts)](https://github.com/vercel-labs/skills/blob/main/src/add.ts](https://github.com/vercel-labs/skills/blob/main/src/add.ts)) , [[https://github.com/vercel-labs/skills/blob/main/src/blob.ts](https://github.com/vercel-labs/skills/blob/main/src/blob.ts)](https://github.com/vercel-labs/skills/blob/main/src/blob.ts](https://github.com/vercel-labs/skills/blob/main/src/blob.ts)) , [[https://github.com/vercel-labs/skills/blob/main/src/skill-lock.ts](https://github.com/vercel-labs/skills/blob/main/src/skill-lock.ts)](https://github.com/vercel-labs/skills/blob/main/src/skill-lock.ts](https://github.com/vercel-labs/skills/blob/main/src/skill-lock.ts))).

* **H–J. Safety, Privacy, Stability:**

* *Privacy:* Sends anonymous install telemetry to `[https://add-skill.vercel.sh/t](https://add-skill.vercel.sh/t)` and queries security-audit endpoints only for repositories GitHub positively confirms are public (DOCUMENTED: [[https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md](https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md)](https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md](https://github.com/vercel-labs/skills/blob/main/docs/troubleshooting.md)) ; OBSERVED: [[https://github.com/vercel-labs/skills/issues/1917](https://github.com/vercel-labs/skills/issues/1917)](https://github.com/vercel-labs/skills/issues/1917](https://github.com/vercel-labs/skills/issues/1917))). Disabled via `DISABLE_TELEMETRY=1` or `DO_NOT_TRACK=1` (IN SOURCE CODE: [[https://github.com/vercel-labs/skills/blob/main/src/telemetry.ts](https://github.com/vercel-labs/skills/blob/main/src/telemetry.ts)](https://github.com/vercel-labs/skills/blob/main/src/telemetry.ts](https://github.com/vercel-labs/skills/blob/main/src/telemetry.ts)) ; DOCUMENTED: [[https://github.com/vercel-labs/skills/blob/main/README.md](https://github.com/vercel-labs/skills/blob/main/README.md)](https://github.com/vercel-labs/skills/blob/main/README.md](https://github.com/vercel-labs/skills/blob/main/README.md))).

* *Stability:* Actively maintained by `vercel-labs` (v1.9.0+ in late 2026) (DOCUMENTED: [[https://github.com/vercel-labs/skills/blob/main/docs/commands.md](https://github.com/vercel-labs/skills/blob/main/docs/commands.md)](https://github.com/vercel-labs/skills/blob/main/docs/commands.md](https://github.com/vercel-labs/skills/blob/main/docs/commands.md))).

---

#### Source 3: `vercel-labs/agent-skills`

* **A–C. Access, Status, Sign-in:** Public GitHub repository `[https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)`) with no token required (DOCUMENTED: [[https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)](https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills))). Every push to `main` publishes an immutable GitHub Release containing an Agent Skills discovery `index.json`, `sha256` checksums, and one packaged artifact per skill, generated by `scripts/build-discovery-index.mjs` (DOCUMENTED: [[https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)](https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)) , [[https://github.com/vercel-labs/agent-skills/releases](https://github.com/vercel-labs/agent-skills/releases)](https://github.com/vercel-labs/agent-skills/releases](https://github.com/vercel-labs/agent-skills/releases))).

* **D–F. Limits, Terms, Data:** Subject to GitHub Release / Raw CDN limits (no API rate limit on `[github.com/.../releases/latest/download/index.json](https://github.com/.../releases/latest/download/index.json)`). Provides skill `name`, `description`, file list, and `SKILL.md` frontmatter.

* **G–J. Download, Safety, Privacy, Stability:** Single skills can be downloaded directly from GitHub Release assets or `[raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/](https://raw.githubusercontent.com/vercel-labs/agent-skills/main/skills/)<skill-name>/SKILL.md` without cloning the whole repo (DOCUMENTED: [[https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills)](https://github.com/vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills))). Actively maintained by Vercel Engineering.

---

#### Source 4: `anthropics/skills`

* **A–C. Access, Status, Sign-in:** Public GitHub repository `[https://github.com/anthropics/skills](https://github.com/anthropics/skills)`), no dedicated REST API beyond GitHub's API and raw file URLs; no token required for public reads (DOCUMENTED: [[https://github.com/anthropics/skills](https://github.com/anthropics/skills)](https://github.com/anthropics/skills](https://github.com/anthropics/skills))).

* **D–F. Limits, Terms, Data:** Subject to GitHub unauthenticated limits (60 API req/hr; unmetered `raw.githubusercontent.com` within fair use) (DOCUMENTED: [[https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api))). **Critical licence note:** Different skill folders inside `anthropics/skills` carry separate `LICENSE.txt` files—some open-source, while document skills `docx`, `pdf`, `pptx`, `xlsx`) are source-available under proprietary terms (OBSERVED: [[https://github.com/soumatheusgomes/vibe-coding-toolkit/blob/main/docs/tools/13-anthropics-skills.md](https://github.com/soumatheusgomes/vibe-coding-toolkit/blob/main/docs/tools/13-anthropics-skills.md)](https://github.com/soumatheusgomes/vibe-coding-toolkit/blob/main/docs/tools/13-anthropics-skills.md](https://github.com/soumatheusgomes/vibe-coding-toolkit/blob/main/docs/tools/13-anthropics-skills.md)) , [[https://localskills.sh/blog/anthropic-skills-explained](https://localskills.sh/blog/anthropic-skills-explained)](https://localskills.sh/blog/anthropic-skills-explained](https://localskills.sh/blog/anthropic-skills-explained))).

* **G–J. Download, Safety, Privacy, Stability:** Fetch individual skill folders via GitHub Git Trees API `GET [https://api.github.com/repos/anthropics/skills/git/trees/main?recursive=1](https://api.github.com/repos/anthropics/skills/git/trees/main?recursive=1)`) filtered by path prefix, then download each file via `[https://raw.githubusercontent.com/anthropics/skills/main/](https://raw.githubusercontent.com/anthropics/skills/main/)<path>`. Actively maintained by Anthropic.

---

#### Source 5: GitHub REST API `api.github.com`)

* **A. Access:** Base URL `[https://api.github.com](https://api.github.com)` (DOCUMENTED: [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

* Code Search: `GET /search/code?q=filename:SKILL.md+<query>&per_page=30&page=1` (DOCUMENTED: [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

* Repo Search: `GET /search/repositories?q=topic:agent-skills+<query>` (DOCUMENTED: [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

* Directory Tree: `GET /repos/{owner}/{repo}/git/trees/{tree_sha}?recursive=1`.

* File/Folder Contents: `GET /repos/{owner}/{repo}/contents/{path}?ref={branch}`.

* **B. Status:** Official, versioned `X-GitHub-Api-Version: 2022-11-28`) REST API (DOCUMENTED: [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

* **C. Sign-in:**

* **Code Search `/search/code`) strictly requires authentication** (returns `401` without a token) (DOCUMENTED: [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

 *Repo Search* `/search/repositories`*), Git Trees* `/git/trees`*), Contents* `/contents`*), and* `raw.githubusercontent.com` *work* *without a token** (DOCUMENTED: [[https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)) , [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

* **D. Limits:**

* *Unauthenticated:* **60 requests/hour** per IP for core endpoints `/git/trees`, `/contents`); **10 requests/minute** for `/search/repositories` (DOCUMENTED: [[https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)) , [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

* *Authenticated (PAT):* **5,000 requests/hour** for core endpoints; **30 requests/minute** for `/search/repositories`; **10 requests/minute** for `/search/code` (DOCUMENTED: [[https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)) , [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

* *Required headers:* `User-Agent` (mandatory; missing `User-Agent` returns `403`), `Accept: application/vnd.github+json`. Supports `ETag` / `If-None-Match` conditional requests `304 Not Modified` does not count against primary rate limit).

* **E. Terms:** GitHub Acceptable Use Policies & Terms of Service allow API access within rate limits; individual repository licences govern downloaded skill files.

* **F. Data:** Repo search returns `full_name`, `description`, `stargazers_count`, `updated_at`, `default_branch`, `topics`, and `license.spdx_id`. Code search only indexes the default branch and files under 384 KB (DOCUMENTED: [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

* **G. Download:** Yes—fetch one folder without cloning the repo by calling `GET /repos/{owner}/{repo}/git/trees/{branch}?recursive=1` (1 API call), filtering `tree` entries where `path.startsWith(skillFolder + "/")` and `type === "blob"`, and downloading each file over `[https://raw.githubusercontent.com/](https://raw.githubusercontent.com/){owner}/{repo}/{branch}/{path}` (0 API rate-limit cost).

---

#### Source 6: Agent Skills Specification `agentskills.io`)

* **A–C. Access, Status, Sign-in:** Open format specification at `[https://agentskills.io/specification](https://agentskills.io/specification)` (DOCUMENTED: [[https://agentskills.io/specification](https://agentskills.io/specification)](https://agentskills.io/specification](https://agentskills.io/specification))). Defines a convention for static domain discovery via `GET https://<domain>/.well-known/skills/index.json` (used by frameworks such as Docus and LiteLLM Skills Gateway) with no authentication required (OBSERVED: [[https://docus.dev/en/ai/skills](https://docus.dev/en/ai/skills)](https://docus.dev/en/ai/skills](https://docus.dev/en/ai/skills)) , [[https://docs.litellm.ai/docs/skills_gateway](https://docs.litellm.ai/docs/skills_gateway)](https://docs.litellm.ai/docs/skills_gateway](https://docs.litellm.ai/docs/skills_gateway))).

* **D–F. Limits, Terms, Data:** `SKILL.md` YAML frontmatter defines:

* Required: `name` (1–64 chars, lowercase alphanumeric + single hyphens, must match parent folder name), `description` (1–1,024 chars) (DOCUMENTED: [[https://agentskills.io/specification](https://agentskills.io/specification)](https://agentskills.io/specification](https://agentskills.io/specification))).

* Optional: `license`, `compatibility` (1–500 chars), `metadata` (string-to-string map), `allowed-tools` (experimental space-separated string) (DOCUMENTED: [[https://agentskills.io/specification](https://agentskills.io/specification)](https://agentskills.io/specification](https://agentskills.io/specification))).

* Optional subfolders: `scripts/`, `references/`, `assets/` (DOCUMENTED: [[https://agentskills.io/specification](https://agentskills.io/specification)](https://agentskills.io/specification](https://agentskills.io/specification))).

* **G–J. Download, Safety, Privacy, Stability:** Client reads `/.well-known/skills/index.json` and fetches each listed file path over HTTPS. Maintained as an open standard initiated by Anthropic in late 2025 (DOCUMENTED: [[https://agentskills.io/home](https://agentskills.io/home)](https://agentskills.io/home](https://agentskills.io/home))).

---

#### Source 7: shadcn Registry `ui.shadcn.com`)

* **A–C. Access, Status, Sign-in:** Official JSON schema `[https://ui.shadcn.com/schema/registry.json](https://ui.shadcn.com/schema/registry.json)` and `registry-item.json`) for UI component registries, not agent skills (DOCUMENTED: [[https://ui.shadcn.com/docs/registry/registry-json](https://ui.shadcn.com/docs/registry/registry-json)](https://ui.shadcn.com/docs/registry/registry-json](https://ui.shadcn.com/docs/registry/registry-json))). Public registries require no token.

* **D–F. Limits, Terms, Data:** Root `registry.json` defines `name`, `homepage`, `include` (paths to sub-registries), and `items` `name`, `type`, `title`, `description`, `author`, `dependencies`, `registryDependencies`, `files`, `categories`, `meta`) (DOCUMENTED: [[https://ui.shadcn.com/docs/registry/registry-json](https://ui.shadcn.com/docs/registry/registry-json)](https://ui.shadcn.com/docs/registry/registry-json](https://ui.shadcn.com/docs/registry/registry-json)) , [[https://ui.shadcn.com/docs/registry/registry-item-json](https://ui.shadcn.com/docs/registry/registry-item-json)](https://ui.shadcn.com/docs/registry/registry-item-json](https://ui.shadcn.com/docs/registry/registry-item-json))). No built-in `license` field in `registry.json`.

* **G–J. Download, Safety, Privacy, Stability:** Single items are fetched as self-contained JSON `registry-item.json`) containing inline file contents/paths, avoiding full repo clones (DOCUMENTED: [[https://ui.shadcn.com/docs/registry/registry-item-json](https://ui.shadcn.com/docs/registry/registry-item-json)](https://ui.shadcn.com/docs/registry/registry-item-json](https://ui.shadcn.com/docs/registry/registry-item-json))). Useful design pattern if your CLI supports custom JSON indexes, though not a source of `SKILL.md` agent skills.

---

#### Source 8: Other Active Skill Directories & Marketplaces

1. **ClawHub `[https://clawhub.ai](https://clawhub.ai)` / `openclaw/clawhub`)**

* **A–D:** Official REST API v1 at `[https://clawhub.ai/api/v1](https://clawhub.ai/api/v1)` (OpenAPI spec at `/api/v1/openapi.json`) (DOCUMENTED: [[https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md)](https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md))). **No token required** for public reads/downloads. Rate limits (anonymous per IP): **3,000 reads/min**, **1,200 downloads/min** (headers: `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `RateLimit-Reset`, `Retry-After`) (DOCUMENTED: [[https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md)](https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md))).

* Search: `GET /api/v1/search?q=<query>&nonSuspiciousOnly=true&limit=<n>`

* Browse/List: `GET /api/v1/skills?sort=downloads&limit=<n>&cursor=<cursor>`

* Version & Scan details: `GET /api/v1/skills/{slug}/versions/{version}` and `GET /api/v1/skills/{slug}/scan?version=<v>`

* Download: `GET /api/v1/download?slug=<slug>&version=<v>` (returns deterministic ZIP bytes for hosted skills, or a JSON GitHub handoff descriptor for GitHub-backed skills) (DOCUMENTED: [[https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md)](https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md))).

* **E:** Explicit third-party reuse permission (DOCUMENTED: [[https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md)](https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md))):

> "You can build a third-party catalog, directory, or search surface on top of ClawHub's public read APIs."

> Requires linking canonical URLs `[https://clawhub.ai/](https://clawhub.ai/)<owner>/skills/<slug>`), not implying endorsement, and respecting moderation filters.

* **H:** Had a major 2026 supply-chain incident ("ClawHavoc", >1,100 malicious skills found) (OBSERVED: [[https://aviatrix.ai/threat-research-center/openclaw-clawhub-malicious-skills-supply-chain-attack-2026/](https://aviatrix.ai/threat-research-center/openclaw-clawhub-malicious-skills-supply-chain-attack-2026/)](https://aviatrix.ai/threat-research-center/openclaw-clawhub-malicious-skills-supply-chain-attack-2026/](https://aviatrix.ai/threat-research-center/openclaw-clawhub-malicious-skills-supply-chain-attack-2026/))); now integrates automated security scanning (with NVIDIA collaboration and public scan signals) and supports `nonSuspiciousOnly=true` filtering (DOCUMENTED: [[https://openclaw.ai/blog/openclaw-nvidia-skill-security](https://openclaw.ai/blog/openclaw-nvidia-skill-security)](https://openclaw.ai/blog/openclaw-nvidia-skill-security](https://openclaw.ai/blog/openclaw-nvidia-skill-security)) , [[https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md)](https://github.com/openclaw/clawhub/blob/main/docs/api.md](https://github.com/openclaw/clawhub/blob/main/docs/api.md))).

2. **SkillsMP `[https://skillsmp.com](https://skillsmp.com)`[)**](https://skillsmp.com](https://skillsmp.com)`)**)

 *Official REST API at* `GET [https://skillsmp.com/api/v1/skills/search?q=](https://skillsmp.com/api/v1/skills/search?q=)<query>&limit=20` *(supports* `creator`*,* `category`*,* `occupation`*,* `language` *filters),* *requires `Authorization: Bearer sk_live_...` API key** (DOCUMENTED: [[https://skillsmp.com/docs/api](https://skillsmp.com/docs/api)](https://skillsmp.com/docs/api](https://skillsmp.com/docs/api))). Unsuitable as a zero-auth default.

3. **Skills Directory `[https://www.skillsdirectory.com](https://www.skillsdirectory.com)`[)**](https://www.skillsdirectory.com](https://www.skillsdirectory.com)`)**)

 *Exposes MCP/API endpoints* `[https://www.skillsdirectory.com/api/mcp](https://www.skillsdirectory.com/api/mcp)` *with* `search_skills`*,* `get_skill`*,* `scan_skill`*),* *requires `Authorization: Bearer YOUR_API_KEY**` (DOCUMENTED: [[https://www.skillsdirectory.com/api-docs](https://www.skillsdirectory.com/api-docs)](https://www.skillsdirectory.com/api-docs](https://www.skillsdirectory.com/api-docs))). Unsuitable as a zero-auth default.

4. **Smithery `[https://smithery.ai](https://smithery.ai)` / `smithery.run`)**

* Hosts agent skills `[https://smithery.ai/skills/](https://smithery.ai/skills/)<owner>/<skill>`) alongside MCP servers with registry browsing APIs, though public unauthenticated skill-specific search contracts and rate limits are not clearly documented (OBSERVED: [[https://smithery.ai/skills/thapaliyabikendra/api-design-principles](https://smithery.ai/skills/thapaliyabikendra/api-design-principles)](https://smithery.ai/skills/thapaliyabikendra/api-design-principles](https://smithery.ai/skills/thapaliyabikendra/api-design-principles)) , [[https://apis.io/providers/smithery/](https://apis.io/providers/smithery/)](https://apis.io/providers/smithery/](https://apis.io/providers/smithery/))).

5. **Tessl Registry `[https://tessl.io/registry](https://tessl.io/registry)`[)**](https://tessl.io/registry](https://tessl.io/registry)`)**)

* Public registry of agent skills `[https://tessl.io/registry/skills](https://tessl.io/registry/skills)`) with sandbox-tested skill evaluations, but no documented public unauthenticated REST search API was found (OBSERVED: [[https://tessl.io/registry](https://tessl.io/registry)](https://tessl.io/registry](https://tessl.io/registry)) , [[https://tessl.io/registry/aimlapi/skills](https://tessl.io/registry/aimlapi/skills)](https://tessl.io/registry/aimlapi/skills](https://tessl.io/registry/aimlapi/skills))).

---

### Specific Checks Answered

1. **What network requests does `npx skills find <query>` make?**

* It issues a single HTTP `GET` request to `${SKILLS_API_URL || '[https://skills.sh](https://skills.sh)'}/api/search?q=${encodeURIComponent(query)}&limit=...` with no authentication header (IN SOURCE CODE: `src/find.ts` in `vercel-labs/skills`, [[https://github.com/vercel-labs/skills/blob/main/src/find.ts](https://github.com/vercel-labs/skills/blob/main/src/find.ts)](https://github.com/vercel-labs/skills/blob/main/src/find.ts](https://github.com/vercel-labs/skills/blob/main/src/find.ts)) ; OBSERVED: [[https://github.com/vercel-labs/skills/issues/686](https://github.com/vercel-labs/skills/issues/686)](https://github.com/vercel-labs/skills/issues/686](https://github.com/vercel-labs/skills/issues/686)) , [[https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825)](https://github.com/vercel-labs/skills/issues/1825](https://github.com/vercel-labs/skills/issues/1825))).

2. **Can GitHub code search be used without a token? Current limits?**

* **No.** `GET /search/code` requires authentication and is limited to **10 requests/minute** even when authenticated (DOCUMENTED: [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))).

 *Unauthenticated limits:* *60 requests/hour** for `/repos/{owner}/{repo}/contents/{path}` and `/repos/{owner}/{repo}/git/trees/{sha}`; **10 requests/minute** for `/search/repositories` (DOCUMENTED: [[https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)) , [[https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search)](https://docs.github.com/en/rest/search/search](https://docs.github.com/en/rest/search/search))). Authenticated (optional `GITHUB_TOKEN`) increases core limits to **5,000 requests/hour** and repo search to **30 requests/minute**.

3. **Ways to search skills with no server of our own and no required token (Ranked):**

1. **ClawHub REST API v1 `[https://clawhub.ai/api/v1/search](https://clawhub.ai/api/v1/search)`[)**](https://clawhub.ai/api/v1/search](https://clawhub.ai/api/v1/search)`)**) — Best overall: officially documented, OpenAPI-specified, explicit third-party catalog permission, 3,000 req/min IP limit, built-in security scan filtering `nonSuspiciousOnly=true`), and direct ZIP/GitHub download descriptors.

2. **[skills.sh](http://skills.sh) Search API `[https://skills.sh/api/search](https://skills.sh/api/search)`[)**](https://skills.sh/api/search](https://skills.sh/api/search)`)**) — Largest GitHub skill index (600k+ skills) and zero-auth, but relies on an undocumented internal endpoint that lacks a stability SLA.

3. **GitHub Repository Search `GET /search/repositories?q=topic:agent-skills+<query>`)** — Official and unauthenticated (10 req/min), though it searches repositories rather than individual `SKILL.md` files inside monorepos.

4. **Static `/.well-known/skills/index.json` & GitHub Release `index.json` feeds** — Zero rate-limit friction for curated official repos (e.g., `vercel-labs/agent-skills`), but requires maintaining a hardcoded list of source URLs in the CLI.

4. **How should the tool handle licences when a source gives none?**

 *Under copyright law, code/instructions without an explicit licence default to* *All Rights Reserved** (users may view/read the public file, but have no automatic legal right to copy, redistribute, or modify it).

* **Recommended CLI behaviour:**

1. Check `SKILL.md` YAML frontmatter `license` field first, then any `LICENSE` / `LICENSE.txt` inside the skill folder, then the parent repository's root licence (via GitHub API `license.spdx_id`).

2. If none is found, display `License: Unspecified (All rights reserved by author)` in the TUI preview, show a confirmation prompt before writing files to disk, and record `"license": "UNSPECIFIED"` in local lock/metadata files.

---

### 4. Recommended v1 Architecture

Use **ClawHub API v1** as the primary, officially supported search/download source, paired with **[skills.sh](http://skills.sh) `/api/search` + GitHub Trees/Raw API** as the secondary source/fallback (accepting an optional `GITHUB_TOKEN` env var to raise GitHub's 60 req/hr limit to 5,000 req/hr). All requests use Node.js 20+ built-in `fetch()` and `node:zlib` (zero third-party dependencies).

#### Exact HTTP Requests (Node.js 20+ `fetch`)

1. **Search (Parallel fan-out to ClawHub + [skills.sh](http://skills.sh)):**

* *Primary (ClawHub):*

`GET [https://clawhub.ai/api/v1/search?q=](https://clawhub.ai/api/v1/search?q=)<encodeURIComponent(query)>&nonSuspiciousOnly=true&limit=20`

Headers: `Accept: application/json`, `User-Agent: <your-cli-name>/<version>`

* *Secondary ([skills.sh](http://skills.sh)):*

`GET [https://skills.sh/api/search?q=](https://skills.sh/api/search?q=)<encodeURIComponent(query)>&limit=20`

Headers: `Accept: application/json`, `User-Agent: <your-cli-name>/<version>`

2. **Preview & File Tree Inspection:**

* *If selected from ClawHub:*

1. `GET [https://clawhub.ai/api/v1/skills/](https://clawhub.ai/api/v1/skills/)<slug>/scan` (check security scan verdict before previewing).

2. `GET [https://clawhub.ai/api/v1/download?slug=](https://clawhub.ai/api/v1/download?slug=)<slug>` — if it returns `application/json` (GitHub-backed skill descriptor), resolve files via GitHub below; if it returns `application/zip`, buffer in memory and parse the ZIP Central Directory `PK\x01\x02`) + `zlib.inflateRawSync` to list files and render `SKILL.md` without touching disk.

* *If selected from [skills.sh](http://skills.sh) or GitHub* `owner/repo` *+* `skillName`*):*

1. Fetch repo metadata (default branch + root licence):

`GET [https://api.github.com/repos/](https://api.github.com/repos/)<owner>/<repo>`

2. Fetch full file tree in **1 API call**:

`GET [https://api.github.com/repos/](https://api.github.com/repos/)<owner>/<repo>/git/trees/<default_branch>?recursive=1`

3. Locate the `SKILL.md` matching `<skillName>` (either root `SKILL.md` or `<folderPath>/SKILL.md` where frontmatter `name === skillName`), collect all sibling/child blobs under `<folderPath>/`, and fetch `SKILL.md` for TUI preview via:

`GET [https://raw.githubusercontent.com/](https://raw.githubusercontent.com/)<owner>/<repo>/<default_branch>/<folderPath>/SKILL.md`

3. **Download (Save Locally):**

* *From ClawHub ZIP:* Extract verified entries from the in-memory ZIP buffer (rejecting any path containing `..` or leading `/` to prevent Zip Slip) into the target directory.

* *From GitHub:* Download each blob in `<folderPath>/` via `GET [https://raw.githubusercontent.com/](https://raw.githubusercontent.com/)<owner>/<repo>/<commit_sha>/<file_path>` (pinning to the `sha` returned by `/git/trees` guarantees atomic file consistency).

#### Error, Offline & Fallback Behaviour

* **Rate Limits `429` / `403` with `X-RateLimit-Remaining: 0`):** Respect `Retry-After` or `X-RateLimit-Reset` headers. If GitHub returns `403` unauthenticated rate limit exceeded, prompt the user to set `GITHUB_TOKEN` and fall back to cloning via local `git` `child_process.execFile('git', ['clone', '--depth=1', ...])`) if installed.

* **Offline Mode:** Catch `TypeError` `fetch failed` / `ENOTFOUND`), cache recent search JSON and `ETag` responses in OS cache dir `~/.cache/<cli-name>/`), and allow searching/previewing previously cached results offline.

* **Source Change Fallback:** Because `skills.sh/api/search` is undocumented, wrap it in a strict response schema validator with a 3-second timeout. If `skills.sh` returns non-200 or an unexpected JSON shape, silently degrade to ClawHub + `GET [https://api.github.com/search/repositories?q=topic:agent-skills](https://api.github.com/search/repositories?q=topic:agent-skills)+<query>` without breaking the TUI.

---

### 5. Field Mapping to Normalized CLI Schema

| Target Field | ClawHub `GET /api/v1/search` & `/versions` & `/scan`) | [skills.sh](http://skills.sh) `GET /api/search` + GitHub `/repos` & `/git/trees`) |

| --- | --- | --- |

| *`id`** | `item.slug` (or `clawhub:<owner>/<slug>`) | `item.id` (e.g., `vercel-labs/skills/find-skills`) |

| *`name`** | `item.name` / `item.slug` | `item.name` (fallback: `SKILL.md` frontmatter `name`) |

| *`description`** | `item.description` / `item.summary` | Parsed from `SKILL.md` YAML frontmatter `description` |

| *`repo`** | GitHub handoff `repo` (if GitHub-backed) or `null` (if hosted) | `item.source` `<owner>/<repo>`) |

| *`path`** | GitHub handoff `path` or `/` (root of ZIP archive) | Matched directory containing `SKILL.md` in `/git/trees` |

| *`ref`** | `item.version` (or GitHub handoff commit/branch) | GitHub `/git/trees` root `sha` (pinned commit SHA) |

| *`installs`** | `item.downloads` (or `item.installs`) | `item.installs` |

| *`stars`** | `null` (unless resolved via GitHub handoff) | GitHub `/repos/{owner}/{repo}` -> `stargazers_count` |

| *`license`** | Skill metadata licence or `SKILL.md` frontmatter `license` | `SKILL.md` `license` -> folder `LICENSE*` -> GitHub `license.spdx_id` |

| *`updated`** | `item.updatedAt` | GitHub `/repos/{owner}/{repo}` -> `pushed_at` / `updated_at` |

---

### 6. Open Questions & Unverified Items

1. **Exact JSON field names in ClawHub's `/api/v1/search` item objects:** While the endpoint path, parameters `q`, `nonSuspiciousOnly`, `limit`), rate limits, and download behavior are documented in `openclaw/clawhub/docs/api.md`, the exact camelCase/snake_case keys of individual search hit objects should be verified against `GET [https://clawhub.ai/api/v1/openapi.json](https://clawhub.ai/api/v1/openapi.json)` during implementation.

2. **Exact numeric rate limits on `skills.sh`:** `skills.sh/terms` states the API is rate-limited per IP, and `skills.sh/docs/api` documents `/api/v1` headers, but exact requests-per-minute thresholds for `/api/search` and `/api/download` are not publicly documented.

3. *`skills.sh` `/api/v1` credential-free roadmap:** Open issues `vercel-labs/skills#1825` and `#2333`) track whether Vercel will promote `/api/search` to a documented unauthenticated v1 contract; monitor those issues for future API migrations.

4. **Smithery & Tessl REST APIs:** Neither `smithery.ai` nor `tessl.io` published a clear, unauthenticated REST search specification for agent skills at the time of investigation.