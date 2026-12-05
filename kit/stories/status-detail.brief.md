---
flow: status-detail
title: See an item's detail, and answer Claude, without leaving the page
short: Detail and asks
number: 2
preset: blueprint
roles: [owner (Itai), Claude threads, Grok, Sunny]
sources:
  - Itai (2026-12-05): "right now - everything sends to a different page. 1. can we show more in our page? for example, instead of sending to github, we show the data in a sidebar/modal (we have a lot of pixel real estate) 2. deeper integration with Claude - enable threads to comment, post questions and make it so it reaches the thread."
  - Proposal doc, 2026-12-05: https://claude.ai/artifact/Ug6xzF5nkEbauXupWqBFue
  - page/src (index.ts, render.ts, access.ts), src/status_sync (github.py, replies.py, cloudflare.py), docs/status.md
  - Claude Code docs, 2026-12-05: scheduled tasks (an API trigger starts a new session each call), cross-session messaging (Claude Code sessions only)
depends_on: [status-sync]
stores_data: yes
epic: 1
issues: [10]
status: for approval
prs: []
version: 2
---
## Story

As an owner, I want to tap any row and see what it is about right on the page: its checks, its size, the latest comments and where it links, with GitHub one icon away instead of the default. When a Claude thread needs me, I want its question on the page as a row I can answer with one tap, and my answer to reach that thread without me finding the PR. It stays event driven, and an agent gets the same detail for fewer tokens than running git or gh itself.

## Screens

Built in three parts that ship one at a time: the panel (steps 1–4), asks (step 5), and answers (steps 6–7).

Starts from: Status page › any row

1. **A row opens its detail.** Desktop: a 480 px panel on the right, the list still in view and the open row marked in ink. Phone: a full-screen sheet with a back arrow. The address is `/<owner>/<repo>/<number>`, so back closes it and the link can be shared. No JavaScript. (H2.1)
2. **A PR's detail.** The head: title, number, who has it next (their mark), its state icon, its one cobalt action, and icons to open it on GitHub and to open its Claude thread. Then its checks, one row each with a pass, fail or running icon, and its size: files changed and lines added and removed. (H2.2, H2.3)
3. **The conversation and links.** The last 5 comments, each with the speaker's mark and age; long ones fold to 6 lines; the status relay and CI bots are left out. Then the issue it closes, the open PRs that mention an issue, and its epic. An epic's detail lists its sub-issues with their state. (H2.4, H2.5)
4. **Agents read the same, for less.** `status-sync --repo o/r --item <number> --text` (one GraphQL call, straight from GitHub) and the page's `/<owner>/<repo>/<number>.txt` give the detail in at most 300 tokens. The same facts through `gh` (the PR, its comments, its check runs) cost about 9,500 tokens raw, or about 700 filtered with `--jq` over three calls (measured on PR 8). Nothing here polls: every Detail is rewritten by the GitHub event that changed it. (H2.6)
5. **Claude asks.** A thread posts a comment with the `status:ask` marker and up to 4 `- [ ]` options on its PR. Each option may say what it means after a colon, and one may be marked `(recommended)`. It shows as a needs-you row with the answer icon and the question as its title; its panel shows the question like Claude's own questions: one numbered row per option with its label, what it means and the recommended one marked first, then a Something else row to type an answer. Asking costs the thread one comment and no reads; it then ends its turn and waits for the PR event, never polling. (H2.7)
6. **You answer.** A tap on an option row, or a typed line under Something else, posts a comment as you on the same PR (or issue), quoting the question and carrying a hidden `status:page` marker. The thread watching that PR wakes with it. The row leaves Needs you, and the answer shows in the conversation. (H2.8, H2.9)
7. **When the page can't post.** With no reply token, or for a viewer who isn't the owner, the panel has no answer box: the owner sees one line linking the token; anyone else sees nothing to tap, and a post from them is refused. (H2.10)

## Data model

- A **Detail** is one open item's panel: body (first 600 characters), checks (name, state), size (files, additions, deletions), the last 5 comments (speaker, age, body), links (closes, mentioned by, epic), and the Claude thread link read from the PR's attribution line. The Action writes one per open item next to the Status, and replaces it when the item changes.
- An **Ask** is the newest comment on an item with the `status:ask` marker from Claude or an agent, with no owner comment after it: question, options, who asked, when.
- An **Answer** is a comment the page posts as the owner on the Ask's item: the quoted question, the answer, the `status:page` marker.

## Code hygiene

- CHANGED `src/status_sync/github.py`: the one GraphQL read adds body, check names and states, and PR size.
- NEW `src/status_sync/detail.py`: pure, turns an item's facts into a Detail and its text.
- NEW `src/status_sync/asks.py`: pure, finds the open Ask on an item (the marker, options, who asked).
- CHANGED `src/status_sync/derive.py`: an open Ask makes a needs-you row with `action: answer`.
- CHANGED `src/status_sync/cloudflare.py`: writes `detail:<repo>#<number>` entries, removes closed ones, and hands the reply token to the page.
- CHANGED `page/src/index.ts`: the `/<owner>/<repo>/<number>` route (`.txt` too) and `POST .../answer`, owner only, same origin only.
- CHANGED `page/src/render.ts`: the panel, the phone sheet, the answer row.
- CHANGED `page/src/access.ts`: returns the sign-in's email for the owner check.
- CHANGED `src/status_sync/cli.py`: `--item <number> --text`.
- CHANGED `kit/kit.css`, `kit/src/kit.html`: a side panel part and the answer icon.
- CHANGED `skills/status-setup`: writes one CLAUDE.md line telling threads to ask on their PR, and opens the token link with issues write ticked.
- CHANGED `docs/status.md`, `README.md`.
- Tests: pytest for detail.py and asks.py; vitest for the route, the panel, and refused posts.

## Modules

- **Contract (the ask):** `<!-- status:ask -->` on its own line, the question, then 0 to 4 lines `- [ ] label (recommended): what it means`, where the mark and the meaning are optional. Anything else in the comment is shown as is.
- **Review (security):** the answer post checks the Access token's email is the owner's, the Origin header is the page's own, and the body is at most 2,000 characters. It writes only comments; never labels, merges or code.
- **Edges:** two open asks on one item → the newest wins. An ask on a closed item → no row. An answer post GitHub refuses → the panel says it wasn't sent and keeps the text.

## Left out

- Posting straight into a Claude thread: nothing outside Claude can, so answers go through the PR.
- Waking a thread that has no PR, or whose session has ended: the answer lands, and the item shows as Claude's turn.
- Answers counting as approval for steps that can't be undone.
- Merge and approve acting in place (see Open).
- Phone notifications.

## Assumed

- Claude threads keep subscribing to their own PRs, so a PR comment wakes them within seconds.
- `MERGE_TOKEN` is a fine-grained token of the owner's; with issues write added it can comment as the owner.
- The 10 comments the read already fetches per item are enough for the panel's 5.
- 300 tokens is counted as characters divided by 4 on the test fixture's largest item.

## Decided

- D-7 One story covers the detail panel, Claude's asks and the owner's answers. (Itai, 2026-12-05)
- D-8 v2 stays event driven and agent native, and must be more token efficient for an agent than running git or gh commands. (Itai, 2026-12-05)

## Open

- Side panel or modal on desktop? Proposed: a side panel, so the list stays in view and rows can be stepped through.
- Should the panel's merge and approve icons act in place (add `ready`, approve the story PR) instead of opening GitHub? Proposed: yes, as a later part, once the page holds a token.
- Can Grok and Sunny ask through the page too? Proposed: yes, the same marker works for any agent in the settings.

## History

| Version | Date | Status | Why it changed | Issues |
|---|---|---|---|---|
| v1 | 2026-12-05 | for approval | "Almost there - I don't approve the question styles. can we do something similar to Claude's?" (Itai) | 10 |
