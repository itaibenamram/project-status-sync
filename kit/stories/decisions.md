# Decisions

The status-sync story was drawn in Sunup as flow 23 (decisions D-92 and D-94 to D-98 there). Here it is flow 1, and its decisions are D-1 to D-6 in the same order.

| ID | Decision | Date | From |
|---|---|---|---|
| D-1 | The status tool is its own product in its own private repo, itaibenamram/project-status-sync, used by Sunup the way Kitflow is | 2026-12-03 | flow-status-sync |
| D-2 | The page is its own site behind the storybook's Cloudflare Access sign-in, saved to the phone's home screen and linked from the storybook; the Project status artifact retires | 2026-12-03 | flow-status-sync |
| D-3 | Any thread may add `ready` to a PR that meets STANDARDS "Merging"; a PR that changes production data or secrets waits for Itai to add `ready` | 2026-12-03 | flow-status-sync |
| D-4 | Itai creates a fine-grained `MERGE_TOKEN` when auto-merge is built | 2026-12-03 | flow-status-sync |
| D-5 | Work is quiet after 24 hours with no commit, comment or CI run | 2026-12-03 | flow-status-sync |
| D-6 | Refreshes run on the home runners and fall back to GitHub's | 2026-12-03 | flow-status-sync |
| D-7 | One story covers the detail panel, Claude's asks and the owner's answers | 2026-12-05 | flow-status-detail |
| D-8 | v2 stays event driven and agent native, and must be more token efficient for an agent than running git or gh commands | 2026-12-05 | flow-status-detail |
| D-9 | The page is a hub for the owner, not an orchestrator: it writes to GitHub or to an agent only after the owner's tap, and one tap sends one complete message to the one agent waiting for it | 2026-12-05 | flow-status-detail |
| D-10 | Cost is counted in wakes per decision and reads after a wake, aiming for one and zero, because a wake re-reads the agent's whole context | 2026-12-05 | flow-status-detail |
| D-11 | Grok and Sunny can ask through the page; their answer reaches them through a Grok Bot routine webhook each, as a later part, with no mention or reassign rules | 2026-12-05 | flow-status-detail |
| D-12 | No MCP server and no GitHub App for the hub for now: MCP can't wake an agent, and an App saves no wakes | 2026-12-05 | flow-status-detail |
| D-13 | A relayed issue reply goes to one PR, the newest open one that mentions the issue; this may be improved later | 2026-12-05 | flow-status-detail |
| D-14 | A message for Grok or Sunny keeps a record comment that opens with For <agent>:, also on a PR a Claude thread watches; that thread stops at the first line | 2026-12-05 | flow-tell-agent |
| D-15 | From an issue, a message for Claude goes as one comment on the newest open PR that mentions it, naming the issue, and none on the issue | 2026-12-05 | flow-tell-agent |
| D-16 | The Tell row shows one mark, whoever has the item; it opens a menu of every agent the item can reach, and a line that starts with @name picks that agent too | 2026-12-05 | flow-tell-agent |
