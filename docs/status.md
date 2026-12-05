# The Status

One JSON object per project, made on every GitHub event by plain rules (no AI calls). `--text` and `/<owner>/<repo>.txt` give the same thing as short text.

| Field | What it holds |
|---|---|
| `version` | `1` |
| `repo`, `generated_at`, `event` | which project, when (UTC), and the event that caused this refresh, like `PR 183 merged` |
| `needs_you[]` | rows waiting on the owner, oldest first; each has `action`: `approve` (a story PR), `merge` (a PR) or `decide` (an issue) |
| `work.stuck`, `work.moving` | counts |
| `work.items[]` | every other open row: stuck first (`fixing`, then `quiet`), oldest first; then the rest, newest first |
| `epics[]` | `number`, `title`, `done`, `in_progress`, `to_do` (sub-issues: closed; open and named by an open PR; the rest) |
| `merged.week[]`, `merged.latest[]` | PRs merged in the last 7 days, newest first; `latest` is the first 3 |
| `app_version` | from the file the settings name |
| `open_work` | any open row at all; the page warns it may be behind after an hour only when this is true |
| `people`, `marks` | display name and kit icon for each actor key |

A row with `action: answer` is an open ask: its `title` is the question and its `note` says who asks. `owner_email` is the sign-in that may answer on the page.

A row: `kind` (`issue` or `pr`), `number`, `title`, `url`, `waiting_on` (`you`, `claude`, or an agent key from the settings), `state` (`fixing`: a red check; `quiet`: nothing for `quiet_hours`; `ready`: labelled ready and green; `running`: checks running; `moving`), `since` (last commit, comment or CI run), `note` (`Sunny replied`, `asked`, `checks passed` and so on), `epic`.

Who has it next: the `needs you` label, or a PR labelled `story`, is the owner. Otherwise the last person to speak, if it isn't Claude, is waiting on Claude (`<Name> replied`). Otherwise an agent assignee (`asked`). Otherwise Claude. A comment carrying the Claude Code footer is Claude's, whoever posted it.

## Detail

One JSON object per open item and per epic, stored under `detail:<owner>/<repo>#<number>` and shown as the page's panel at `/<owner>/<repo>/<number>` (`.json` and `.txt` too). An event rewrites only the Details it changed and removes those of closed items; `meta:details:<owner>/<repo>` keeps a digest of each one stored.

An item: the row's own fields (`kind`, `number`, `title`, `url`, `waiting_on`, `state`, `since`, `note`, `action`), then `epic` (`number`, `title`), `body` (the first 600 characters, without the attribution line), `comments` (the last 5, newest first: `who`, `at`, `body`, with hidden markers and the Claude Code footer taken out) and `comments_total`. A PR adds `checks` (`name`, `state`: `pass`, `fail` or `run`, `at`), `size` (`files`, `added`, `removed`), `closes` and `thread` (the Claude thread link from the PR's attribution line). An issue adds `mentioned_by`: the open PRs that close or mention it.

An epic: `kind: epic`, `number`, `title`, `url`, and `subs` (`number`, `title`, `state`: `done`, `in progress` or `to do`).

Every Detail carries `text`: the same facts in at most 1,200 characters, which is what `status-sync --item <number> --text` prints.

An item with an open ask also carries `ask`: `question`, `options` (`label`, `meaning`, `recommended`; the recommended one first), `who`, `at`, and `webhook` (the asker takes answers by webhook). After the owner answers, `ask` is gone and the answer is the newest comment. The page keeps `answered:<owner>/<repo>#<number>` for an hour so the panel can say Sent before the next refresh.

A Detail also carries `reach`: the agents a line from the page can go to, whoever has the item first (`claude` when the item is a PR or an open PR mentions the issue, then each agent with `webhook: true`). An issue's `claude_pr` is the PR a line for Claude goes to. A comment the owner sent from the page has `to`: the agent its first line names (`For <Agent>:`), else `claude`.

A PR merged in the last week that is among the 10 newest merged also has a Detail, with `state: merged`, `since` (when it merged), its checks, size and conversation, so Merged lately opens in the panel.
