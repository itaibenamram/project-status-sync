---
flow: status-sync
title: See where the project stands without asking
short: Project status
number: 1
preset: blueprint
roles: [owner (Itai), Claude threads, Grok (sunup-finops-advisor), Sunny (sunny-sunup-finance)]
sources:
  - Sunup issue itaibenamram/Personal-finance#185, Sunup epic #80; this repo's issue #1
  - Itai (2026-12-03): "I feel that I asked you 100 times to update the board. i want event driven, not scheduled. I know orchestration is token consuming. And after a few days of work - we're not 100% synced."
  - Itai (2026-12-03): "Github didn't give me the view I expected." and the orchestration between Claude and Grok "is getting better - but not 100% yet"
  - Itai (2026-12-03): "lets debug/research what I've been constantly asking YOU for the past 4-5 days", then "I agree" to the three fixes
  - Project chat audit, Nov 30 to Dec 3: ~65 of ~170 of Itai's messages were status questions (see #185)
  - Itai (2026-12-03): the storybook should answer most "what's going on" questions
  - Itai (2026-12-03): "we're a different product that claude project uses - so almost a full new look"; cobalt, meaning "something needs you"; "I want us to use more icons as well (merge and approve for example)"
  - STANDARDS.md (Asking Itai, Who wrote a comment, Merging), .github/workflows/agent-bridge.yml, storybook-site.yml
  - tools/storybook-site (build.mjs, src/gate.ts, wrangler.jsonc)
  - Project status artifact (2026-12-02, v4 look Itai kept): rows with a status word, issue or PR number on every row, a light progress bar per area; drawn in v3 with this repo's own kit (kit.brief.md, v3.0)
  - GitHub docs: built-in project automations can't react to labels; GITHUB_TOKEN can't write a user-owned project; merges made with GITHUB_TOKEN don't start other workflows
depends_on: []
stores_data: yes
epic: 1
issues: [1]
status: changed
prs: [4, 5, 6, 7, 8]
version: 3
---
## Story

As an owner, I want one page that always shows where the project stands: what's waiting on me, on Grok, on Sunny and on Claude, what's being built, what's ready, what has gone quiet and what merged. It updates itself on every GitHub change, with no AI and no one asking. Green PRs merge themselves, and an answer left on an issue always reaches someone, so I stop being the messenger.

## Screens

Built in three parts that can ship one at a time: the Status page (steps 1–5), auto-merge (step 7), and replies that reach a thread (step 8). The page tells one story in three sections, always in this order: does anything need me, how is the work moving, are we getting there.

Starts from: Phone home screen › Status

1. **Answer first: what needs you.** One line says how many things need you ("3 things need you"), then those items, each with what it is, its number, how long it has waited and its one icon action in cobalt (approve, merge, decide). Desktop: the answer and Needs you across the top, The work and Getting there side by side below. (H1.1)
2. **Who has each piece of work.** The work is one list; each row starts with the mark of who has it next (Claude, Grok, Sunny). An issue whose last word is yours, Grok's or Sunny's with no Claude reply after it is Claude's turn. (H1.2)
3. **What's stuck comes first.** Counts of stuck and moving work open The work. Only exceptions get a mark: Fixing (a red check) and Quiet (24 hours with nothing), an icon with its word on desktop and the icon alone on the phone. They sort to the top. (H1.3, H1.4)
4. **Getting there.** Each epic with how much of it is done, the latest merges with all of the week's one tap away, and the phone app's version. (H1.5, H1.6)
5. **Nothing needs you, and when the page is behind.** With nothing waiting, the opening line says "Nothing needs you". If the last update is over an hour old while work is open, a quiet warning sits above the answer. (H1.7)
6. **No one keeps it up to date.** Each GitHub event refreshes the page within about a minute, with no AI calls; a burst makes one refresh. `building` and `review` stop being labels, and `needs you` comes off by itself when Itai replies without the Claude Code footer. (H1.8, H1.9)
7. **Green PRs merge themselves.** A thread adds `ready` to a PR that meets STANDARDS "Merging"; an off-the-shelf Action squash-merges it once every check is green and the branch is up to date, and the usual deploys still run. (H1.10)
8. **Every reply reaches a thread.** The relay also carries Itai's own issue comments to one open PR, the newest that mentions the issue; a reply with no open PR shows as Claude's turn in The work. (H1.11)

## Data model

- An **Item** is one open issue or PR: number, title, epic, waiting on (you, Grok, Sunny, Claude or no one), state (story, building, fixing, ready, quiet) and last activity.
- A **Status** is one snapshot: the items, merged lately, epic progress, app version, when it was made and which event caused it.
- Each refresh replaces the last Status, and nothing keeps history (GitHub already does).

## Code hygiene

The tool lives in its own private repo, `itaibenamram/project-status-sync` (D-1). Sunup is its first user and only plugs it in.

In `project-status-sync`:
- `action.yml`: a reusable GitHub Action that Sunup calls with `uses: itaibenamram/project-status-sync@v1`.
- `src/status_sync/` (Python with uv): `derive.py` is pure and turns GitHub facts into a Status, `github.py` reads issues, PRs, checks and sub-issues with one GraphQL call, `publish.py` writes the Status to Cloudflare KV, `relay.py` quotes replies onto open PRs, and `cli.py` is the entrypoint. pytest unit tests cover every rule in `derive.py`, and KV writes are tested against a local Miniflare KV.
- `page/`: a small Worker that serves `/` and `/status.json` from KV behind Cloudflare Access, with its own tests and deploy script.
- `README.md`: setup for any repo. The settings file names the owner, the agent accounts and their names, the epics, where the app version lives, and the "quiet" window.

In Sunup:
- NEW `.github/status-sync.yml`: Sunup's settings (Itai, Grok, Sunny, Claude's footer, epics #58, #32 and #80, `finance/android/gradle.properties`).
- NEW `.github/workflows/status-sync.yml`: runs the Action on issue, PR, comment, review and CI-done events. One run at a time, with the newest winning. Runs on `CI_RUNNER`, falling back to GitHub's runners.
- NEW `.github/workflows/automerge.yml`: the off-the-shelf merge Action, with label `ready` and squash merges.
- REMOVED `.github/workflows/agent-bridge.yml`: its job moves into the Action's relay.
- CHANGED `STANDARDS.md` (Asking Itai, Merging): the labels, `ready`, and the agents' one rule, which is that every PR names its issue.
- The storybook links to the status page.
- Retired: the `building` and `review` labels, and the hand-made Project status artifact, which gets a "moved" line.

## Left out

- The GitHub Projects board. It keeps its built-in automations and nothing writes to it.
- Phone notifications when something new waits on you. The coordinator's ping covers this for now.
- History or charts of how status changed over time.
- Anything that needs an AI model to decide a status.

## Assumed

- The existing `STORYBOOK_DEPLOY_TOKEN` (from the Edit Cloudflare Workers template) can deploy the page and create and write its KV namespace, so no new Cloudflare token is needed.
- The Sunup repo can use an Action from another private repo of Itai's once he allows it in `project-status-sync`'s Settings › Actions › Access.
- The Actions token can read everything the page needs (issues, PRs, checks, sub-issues) in this repo.
- The page follows the Project status look Itai kept (one column, a number on every row, light progress bars) in this product's own kit: cobalt only for what needs you, icons for actions and states, light and dark.

## Decided

- D-2 The page is its own site behind the storybook's Cloudflare Access sign-in, saved to the phone's home screen and linked from the storybook; the Project status artifact retires. (Itai, 2026-12-03)
- D-3 Any thread may add `ready` to a PR that meets STANDARDS "Merging"; a PR that changes production data or secrets waits for Itai to add `ready`. (Itai, 2026-12-03)
- D-4 Itai creates a fine-grained `MERGE_TOKEN` when auto-merge is built. (Itai, 2026-12-03)
- D-5 Work is quiet after 24 hours with no commit, comment or CI run. (Itai, 2026-12-03)
- D-6 Refreshes run on the home runners and fall back to GitHub's. (Itai, 2026-12-03)
- D-1 The status tool is its own product in its own private repo, `itaibenamram/project-status-sync`, used by Sunup the way Kitflow is. (Itai, 2026-12-03)

## Open

- Approved.

## History

| Version | Date | Status | Why it changed | Issues |
|---|---|---|---|---|
| v1 | 2026-12-03 | for approval | "Not clear at all. sections need to be clearer. what's the story we're telling here? where should the eyes go first? what's the visual hierarchy here?" (Itai, on step 1) | 185 |
| v2 | 2026-12-03 | for approval | "we're a different product that claude project uses - so almost a full new look" and "I want us to use more icons as well" (Itai): redrawn in Project status's own kit | 1 |
| v3 | 2026-12-05 | in development | "When several open PRs mention the same issue, I think it's fine if only the newest one is the one that posts to it." (Itai, #12) | 1 |
