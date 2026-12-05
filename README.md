# project-status-sync

A project status page that keeps itself up to date from GitHub events, with no AI tokens. It shows what's waiting on you, on Claude, Grok and Sunny, what's stuck, and how far each epic has come. Green PRs merge themselves, and replies on issues always reach a thread.

Sunup (itaibenamram/Personal-finance) will be its first user once it's done.

## Story

The story is a [Kitflow](https://github.com/itaibenamram/kitflow) story in `kit/`:

- [kit/index.html](kit/index.html): the storybook (open in a browser)
- [kit/stories/status-sync.brief.md](kit/stories/status-sync.brief.md): the brief
- [kit/flow-status-sync.html](kit/flow-status-sync.html): the drawn story, v3, approved (also at https://claude.ai/artifact/KopmfmHHbWs8mnKsku1S9N)
- [kit/stories/status-sync.md](kit/stories/status-sync.md): the same story as markdown
- [kit/stories/checks.md](kit/stories/checks.md) and [kit/stories/decisions.md](kit/stories/decisions.md): checks H1.1 to H1.11 and decisions D-1 to D-6 (flow 23, D-92 and D-94 to D-98 in Sunup)

Rebuild and check it with `node kit/build.mjs`.

## Kitflow

`.claude/settings.json` installs the Kitflow plugin for every Claude Code session in this repo. Cloud sessions also need it added once under your account's plugins at claude.ai/customize/plugins.

## Use it

Three things in the project's repo, and an optional fourth. An agent can do the first two with the `/status-setup` skill (see [Claude Code](#claude-code)); the tokens are yours.

1. **Settings** at `.github/status-sync.yml` ([a full one](tests/data/settings.yml)):

   ```yaml
   owner: your-login              # whose "needs you" the page answers
   viewers: [you@example.com]     # who may open the page (Cloudflare Access)
   agents:                        # other actors: GitHub logins, and a kit icon for their mark
     grok: { name: Grok, logins: [your-grok-bot], icon: sparkles }
   epics: [58, 32]                # issues whose sub-issues show progress
   app_version: { file: android/gradle.properties, key: VERSION_NAME }
   ```

2. **Workflow** at `.github/workflows/status-sync.yml` ([this repo's own](.github/workflows/status-sync.yml) is complete):

   ```yaml
   on:
     issues:
     issue_comment:
     pull_request: { types: [opened, reopened, closed, labeled, unlabeled, synchronize, ready_for_review] }
     pull_request_review:
     workflow_run: { workflows: [CI], types: [completed] }   # your CI workflow's name: a check finishing refreshes too
     push: { branches: [main] }                              # after a merge, ready PRs that fell behind are updated
     workflow_dispatch:
   concurrency: { group: status-sync, cancel-in-progress: true }   # a burst of events makes one refresh
   permissions: { contents: read, issues: write, pull-requests: write, checks: read, statuses: read }
   jobs:
     refresh:
       runs-on: ubuntu-latest
       steps:
         - uses: itaibenamram/project-status-sync@main
           with: { cloudflare-token: ${{ secrets.CLOUDFLARE_API_TOKEN }} }
   ```

3. **One Cloudflare token.** [Create it here](https://dash.cloudflare.com/?to=/:account/api-tokens&permissionGroupKeys=%5B%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22workers_kv_storage%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22access%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22access_acct%22%2C%22type%22%3A%22read%22%7D%5D&name=Project%20status): the permissions come ticked (Workers Scripts edit, Workers KV Storage edit, Access apps edit, Access organization read). Save it as the repo secret `CLOUDFLARE_API_TOKEN`.

4. **Optional: green PRs merge themselves.** [Create a fine-grained token here](https://github.com/settings/personal-access-tokens/new?name=MERGE_TOKEN&description=Project+status%3A+merges+PRs+labelled+ready&expires_in=366&contents=write&pull_requests=write&workflows=write) (contents, pull requests and workflows: write come ticked; pick this repo under Repository access) and save it as the repo secret `MERGE_TOKEN`. Then a PR labelled `ready` squash-merges once every check is green and its branch is up to date; a branch that is behind is updated first. It merges with your token, so the workflows that run after a merge, like deploys, still start.

Besides the refresh, a new comment on an issue sets off two things. If the owner wrote it without the Claude Code footer, `needs you` comes off. The owner's and each agent's comments are also quoted on one open PR, the newest that mentions the issue, which wakes the Claude thread watching that PR. One reply wakes one thread. A reply with no open PR shows on the page as Claude's turn. Set `replies: "false"` to turn this off. The page reads a PR's state from GitHub, so labels like `building` or `review` aren't needed and can be deleted.

On its first run the Action sets up the rest and says what it made: the storage, the page, and an Access sign-in for `viewers`. The run's summary links the page, at `https://project-status.<your-subdomain>.workers.dev/<owner>/<repo>`. More projects share the same page and storage; each adds only steps 1 to 3. Without the token the Action still works out the Status and keeps it on the run.

If Zero Trust has never been opened on the account, the run asks you to open it once to pick a team name; the page stays closed until then.

## For agents

Agents don't need the page. Each is a few hundred tokens:

- `uvx --from git+https://github.com/itaibenamram/project-status-sync status-sync --repo owner/name --text` prints the Status as short text, straight from GitHub (uses `GITHUB_TOKEN` or `gh auth token`).
- The page serves the same text at `/<owner>/<repo>.txt`, and the full Status at `.json`.
- One item: add `--item <number>` for its detail (who has it, checks, size, the latest comments, links) in at most 300 tokens. The page serves the same at `/<owner>/<repo>/<number>.txt`, and opens it as a panel at `/<owner>/<repo>/<number>`.
- [docs/status.md](docs/status.md) describes the Status in one screen.

### Asking the owner

An agent that needs a call from the owner posts one comment on its own PR (or issue), then ends its turn and waits. It doesn't poll, and it reads nothing first:

```
<!-- status:ask -->
Should the export include closed accounts?
- [ ] Only ones closed this year (recommended): adds the 4 accounts closed in 2025
- [ ] Yes, all of them
- [ ] No: open accounts only, as today
```

The marker goes on its own line, then the question on one line, then up to 4 options; `(recommended)` and the meaning after the colon are optional. It shows on the page as a needs-you row. The owner's tap comes back as one comment on the same item, holding the question, the choice and what it means, with `<!-- status:page -->`. That is the whole message: nothing else is posted anywhere, and no other thread is woken. An answer is information, never approval for a step that can't be undone.

The page writes only after the owner's tap. To answer, it uses the `merge-token` (give it issues: write to answer on issues too), and only the sign-in named by `owner_email` in the settings (the first of `viewers` unless set) may answer.

### Agents that take answers by webhook

An agent that doesn't watch GitHub comments, such as a Grok Bot routine, can get the owner's answer pushed to it. Give it `webhook: true` in the settings, and save the repo secret `AGENT_WEBHOOKS` with one line per agent, `<agent key> <url> <key>`, passed to the Action as `agent-webhooks`. When that agent asked, the page also sends one `POST <url>` with `Authorization: Bearer <key>` and JSON `repo`, `item`, `url`, `question`, `answer`, `meaning`, `from`. A run starts only for an answer meant for that agent, and it needs no read to understand it.

### Telling one agent

For the owner, every open item's panel ends with a Tell row: one mark that says who the line is for (whoever has the item), a line to type in, and a send icon. The mark opens a menu of every agent the item can reach, and a line that starts with `@name` goes to that agent whatever the menu says. One line goes to one agent:

- **Claude**: one comment as the owner on the PR. From an issue, it goes on the newest open PR that mentions the issue and opens with `On #<issue>:`.
- **An agent with a webhook**: one `POST <url>` with `Authorization: Bearer <key>` and JSON `repo`, `item`, `url`, `message`, `from`, then one comment on the item whose first line is `For <Agent>:`, so the conversation stays whole. If the webhook refuses, nothing is posted.

A comment that opens with `For <Agent>:` is relayed to no PR, and an answer to an agent's ask opens the same way. A Claude thread that wakes on one on its own PR should stop at that first line; `/status-setup` writes that rule into `CLAUDE.md`.

## Claude Code

This repo is also a Claude Code plugin with one skill, `/status-setup`: it reads a project, writes its settings and workflow, and gives you the token link. Add it with `/plugin marketplace add itaibenamram/project-status-sync`, then `/plugin install project-status@project-status`.

## Develop

`uv run pytest` runs the rules' tests against recorded-shape GitHub data in `tests/data`. `uv run status-sync --facts facts.json` derives a Status from saved facts without calling GitHub.

`tests/test_cloudflare.py` runs the one-token setup against a local stand-in of the Cloudflare API routes it uses.

The page: `cd page && npm ci && npm test` runs the Worker's tests in the Workers runtime with local KV. They render `tests/data/status.json`, which a Python test keeps equal to what the engine writes. The page's styles and icons come from `kit/kit.css` and `kit/icons.svg` at build time.
