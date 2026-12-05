---
flow: tell-agent
title: Tell one agent something from the page
short: Tell one agent
number: 3
preset: blueprint
roles: [owner (Itai), Claude threads, Grok, Sunny]
sources:
  - Itai (2026-12-05): "only if the user comments or answers a message, it would trigger, you know, whoever is relevant... Do we add mentions as well, so we can trigger someone specific and not the whole group? Like, what if Claude and Grokbot both commented, and then I add a comment? Who wakes up? Everyone? What if I just need Sunny to wake up or Claude to wake up?"
  - Issue #14
  - Flow 2 (status-detail), decisions D-9 to D-13
  - page/src (index.ts, deliver.ts, render.ts), src/status_sync (asks.py, replies.py, detail.py)
depends_on: [status-detail]
stores_data: yes
epic: 1
issues: [14]
status: in development
prs: [16]
version: 2
---
## Story

As an owner, I want to write one line on an item's panel and pick who it is for: Claude, Grok or Sunny. Only that one wakes, with the whole message, and nobody else is disturbed. The row shows one face however many agents there are: I tap it to pick another, or start the line with @ and a name.

## Screens

Starts from: Status page › any row › its panel

1. **A Tell row closes the panel.** Under the conversation: one mark that says who the line is for, one line to type in, and a send icon. The mark is whoever has the item. It is there for the owner on every open PR and issue, also when nobody asked anything. (H3.1)
2. **You pick one, from a menu or with @name.** A tap on the mark opens a menu of every agent the item can reach, whoever has it first; it is a one-of choice and holds 3 agents or 20. A line that starts with @ and a name goes to that agent whatever the menu says. An agent this item can't reach isn't offered: Claude needs a PR with a thread on it (on an issue, the newest open PR that mentions it), and any other agent needs a webhook. No JavaScript. (H3.2)
3. **Telling Claude.** Send posts one comment as you on the PR, with your line and the hidden `status:page` marker. The thread watching that PR wakes with it. Nothing else is written. From an issue, the comment goes on the PR and names the issue. (H3.3)
4. **Telling Grok or Sunny.** Send makes one POST to that agent's webhook: repo, item, link and your line. A run starts for that agent only, and it reads nothing else to understand it. The page also leaves one comment on the item so the conversation stays whole, and its first line is `For Grok:` (or Sunny). (H3.4)
5. **Everyone else stays asleep, or stops at once.** A comment that opens with `For <agent>:` is relayed to no PR. A Claude thread that wakes on one, because it sits on its own PR, stops after the first line: one line in CLAUDE.md, written by setup, tells it to. An answer to Grok's or Sunny's ask gets the same first line. (H3.5, H3.6)
6. **You see where it went.** The message shows in the conversation with your mark, an arrow and the mark of who it was for. If the webhook refuses, the panel says the agent wasn't reached and keeps your line; without a reply token, or for a viewer who isn't the owner, there is no Tell row and a post is refused. (H3.7)

## Data model

- A **Message** is one line from the owner to one agent about one item: the text (at most 2,000 characters), the recipient, the item. It is not stored by the page: it lives as the GitHub comment, and the recipient is read back from the comment's first line (`For <agent>:`) or, with no such line, is Claude.
- An item's **reach** is the list of agents a Message can go to: Claude when the item is a PR or an open PR mentions it; an agent when it has `webhook: true` in the settings and a line in `AGENT_WEBHOOKS`.

## Code hygiene

- CHANGED `page/src/render.ts`: the Tell row, the one mark and its menu, the "to" mark in the conversation.
- CHANGED `page/src/index.ts`: `POST /<owner>/<repo>/<number>/tell`, with the same owner, origin and length checks as the answer post.
- CHANGED `page/src/deliver.ts`: a Message to Claude is one comment; to an agent, one webhook POST and one `For <agent>:` comment. An answer to an agent's ask gains the same first line.
- CHANGED `src/status_sync/detail.py`: a Detail gains `reach`, and a comment gains `to` when it opens with `For <agent>:`.
- CHANGED `src/status_sync/replies.py`: no change in behaviour (page comments are already relayed to no one); a test pins it for `For` comments.
- CHANGED `skills/status-setup`: the CLAUDE.md line gains "stop on a comment that opens with For and another agent's name".
- CHANGED `kit/kit.css`, `kit/src/kit.html`: the Tell row and the one-of marks.
- CHANGED `README.md`, `docs/status.md`.
- No migration. Tests: vitest for the route, one write per Message, the refused posts; pytest for `reach` and `to`.

## Modules

- **Contract (the webhook):** the same POST as flow 2's, with `message` in place of `question`, `answer` and `meaning`: `repo`, `item`, `url`, `message`, `from`.
- **Contract (the first line):** `For <Agent name>:` alone on the comment's first line, the name as in the settings. Anything after it is the message.
- **Review (security):** owner only, same origin only, comments only; never labels, merges or code. A Message is information for the agent, never approval for a step that can't be undone.
- **Edges:** an item that reaches no one → no Tell row. The webhook refuses → the comment is not posted either, the panel says so and keeps the line. GitHub refuses the record comment after the webhook went → the panel says it was sent but not recorded.

## Left out

- @name anywhere but the start of the line, and a list that follows as you type: the page has no script.
- One message to several agents: send it twice.
- Telling a person, or anyone not in the settings.
- Attachments and formatting.
- Waking a Claude thread that has no PR.

## Assumed

- The one who has the item (`waiting_on`) is the right first pick; when that is you, Claude is picked on a PR and the assigned agent on an issue.
- A Message doesn't change whose turn it is by itself: the normal rules read the new comment.
- Itai's bots no longer watch every comment (the prompt sent to Sunny on 2026-12-05 drops that watch), so the record comment starts no run.

## Decided

- D-14 A message for Grok or Sunny keeps a record comment that opens with `For <agent>:`, also on a PR a Claude thread watches; that thread stops at the first line. (Itai, 2026-12-05)
- D-16 The Tell row shows one mark, whoever has the item; it opens a menu of every agent the item can reach, and a line that starts with @name picks that agent too. Still one message to one agent. (Itai, 2026-12-05)
- D-15 From an issue, a message for Claude goes as one comment on the newest open PR that mentions it, naming the issue, and none on the issue. (Itai, 2026-12-05)

## Open

- Approved.

## History

| Version | Date | Status | Why it changed | Issues |
|---|---|---|---|---|
| v1 | 2026-12-05 | for approval | "for scale we can't have all 3 icons in the text box, it needs to be one icon, you press it - it opens a menu and the others are selectable (what if there are 10 bots? 20 bots?... ) maybe a "@mention" feature will be useful here.." (Itai) | 14 |
