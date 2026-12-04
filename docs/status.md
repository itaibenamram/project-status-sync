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

A row: `kind` (`issue` or `pr`), `number`, `title`, `url`, `waiting_on` (`you`, `claude`, or an agent key from the settings), `state` (`fixing`: a red check; `quiet`: nothing for `quiet_hours`; `ready`: labelled ready and green; `running`: checks running; `moving`), `since` (last commit, comment or CI run), `note` (`Sunny replied`, `asked`, `checks passed` and so on), `epic`.

Who has it next: the `needs you` label, or a PR labelled `story`, is the owner. Otherwise the last person to speak, if it isn't Claude, is waiting on Claude (`<Name> replied`). Otherwise an agent assignee (`asked`). Otherwise Claude. A comment carrying the Claude Code footer is Claude's, whoever posted it.
