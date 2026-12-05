---
name: status-setup
description: Use when the user wants a repo connected to the Project status page (project-status-sync), asks for /status-setup, or asks what needs them across a project's issues and PRs and the repo has no .github/status-sync.yml yet.
---

# Connect a repo to Project status

The page keeps itself up to date from GitHub events with plain rules. Connecting a repo takes two files, which you write, and one Cloudflare token, which the owner makes. Everything in Cloudflare is created by the Action's first run.

## 1. Read the repo (no questions yet)

- `owner`: the repo owner's login, or the person who asks for things in issues if the owner is an org.
- `viewers`: the owner's email. Use `git log --format=%ae -1 --author=<owner>`; ask only if that gives nothing or a noreply address.
- `agents`: other bots or people who get asked for things in issues and PRs. Look at the last 50 issue and PR comment authors (`gh api 'repos/<repo>/issues/comments?per_page=50' --jq '.[].user.login' | sort | uniq -c`). Anyone but the owner, Claude and github-actions who comments often is a candidate. Give each a short key, a name and an icon from the kit (`sparkles`, `sun`, `wrench`, `user`, `flag`).
- `epics`: open issues that have sub-issues (`gh api 'repos/<repo>/issues?state=open&per_page=100' --jq '.[] | select(.sub_issues_summary.total > 0) | .number'`).
- `app_version` (optional): a file in the repo that holds the app's version, such as `gradle.properties` with `VERSION_NAME`, or `package.json`, which needs no key.
- The CI workflow's `name:` in `.github/workflows/`, for `workflow_run`.

## 2. Write two files and one CLAUDE.md line on a branch, and open a PR

`.github/status-sync.yml`, with a one-line comment above each field saying where its value came from:

```yaml
owner: <login>
viewers: [<email>]
agents:
  <key>: { name: <Name>, logins: [<login>], icon: <icon> }
epics: [<n>, ...]
app_version: { file: <path>, key: <KEY> }
```

A line in the repo's `CLAUDE.md` (make the file if there is none), so threads ask through the page instead of guessing or polling:

```
To ask the owner something, post one comment on your PR with `<!-- status:ask -->` on its own line, the question on the next line, then up to 4 `- [ ] label (recommended): what it means` options. Then end your turn; the answer arrives as a comment on that PR. A PR comment that opens with `For <name>:` and another agent's name isn't for you: end your turn without replying.
```

`.github/workflows/status-sync.yml`: copy it from the README's "Use it" step 2, with the CI workflow's name filled in. If there is no CI workflow, drop `workflow_run`.

## 3. Hand the owner the one step that is theirs

In one short message: the PR link, then the token. Use the token link from the README's "Use it" step 3, and say to save the token as the repo secret `CLOUDFLARE_API_TOKEN` at `https://github.com/<repo>/settings/secrets/actions/new`. If the owner wants green PRs to merge themselves, add the README's step 4 token link too (secret `MERGE_TOKEN`), and say they pick the repo under Repository access. Say that once the PR is merged, the first event sets up the page and the run's summary links it.

## Check it

After the first run, `gh api repos/<repo>/actions/runs?per_page=5` shows the Project status run. Its log lists what it created, and any `::warning::` is a step left to the owner, such as opening Zero Trust once. `status-sync --repo <repo> --text` (README, "For agents") shows the same Status as text without the page.
