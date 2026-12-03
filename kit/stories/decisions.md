# Decisions

The status-sync story was drawn in Sunup and keeps the IDs it had there.

| ID | Decision | Date | From |
|---|---|---|---|
| D-92 | The status tool is its own product in its own private repo, itaibenamram/project-status-sync, used by Sunup the way Kitflow is | 2026-12-03 | flow-status-sync |
| D-94 | The page is its own site behind the storybook's Cloudflare Access sign-in, saved to the phone's home screen and linked from the storybook; the Project status artifact retires | 2026-12-03 | flow-status-sync |
| D-95 | Any thread may add `ready` to a PR that meets STANDARDS "Merging"; a PR that changes production data or secrets waits for Itai to add `ready` | 2026-12-03 | flow-status-sync |
| D-96 | Itai creates a fine-grained `MERGE_TOKEN` when auto-merge is built | 2026-12-03 | flow-status-sync |
| D-97 | Work is quiet after 24 hours with no commit, comment or CI run | 2026-12-03 | flow-status-sync |
| D-98 | Refreshes run on the home runners and fall back to GitHub's | 2026-12-03 | flow-status-sync |
