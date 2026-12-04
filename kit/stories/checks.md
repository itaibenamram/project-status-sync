# Checks

| ID | Check | Status | Flow | Evidence | Verified |
|---|---|---|---|---|---|
| H1.1 | The page opens on one line saying how many things need the owner, then those items, each with what it is, its number, how long it has waited and the one action it needs; with none it says Nothing needs you | partly | flow-status-sync | tests/test_derive.py › test_needs_you_lists_each_item_oldest_first_with_its_one_action |  |
| H1.2 | Every open item in The work shows who has it next with that actor's mark (Claude, Grok, Sunny), including issues whose last word is the owner's, Grok's or Sunny's with no Claude reply after it | partly | flow-status-sync | tests/test_derive.py › test_who_has_each_item_next |  |
| H1.3 | The work opens with counts of stuck and moving work, and lists a PR with a red check as Fixing | partly | flow-status-sync | tests/test_derive.py › test_the_work_opens_with_counts_and_a_red_check_is_fixing |  |
| H1.4 | Open work with no commit, comment or CI run for 24 hours is marked Quiet, and stuck items come before the rest | partly | flow-status-sync | tests/test_derive.py › test_quiet_after_24_hours_and_stuck_comes_first |  |
| H1.5 | Getting there lists the latest PRs merged in the last 7 days, newest first, with all of them one tap away, and the phone app's current version | partly | flow-status-sync | tests/test_derive.py › test_merged_in_the_last_7_days_newest_first_latest_three |  |
| H1.6 | Each epic shows how many of its sub-issues are done and in progress, as numbers and a light bar | partly | flow-status-sync | tests/test_derive.py › test_each_epic_counts_done_in_progress_and_to_do |  |
| H1.7 | The page says when it last changed and which event changed it, and warns that it may be behind when the last update is over an hour old while work is open | partly | flow-status-sync | tests/test_derive.py › test_status_says_when_and_why_it_changed |  |
| H1.8 | Every issue, PR, label, assignment, comment, review, merge or CI-done event refreshes the page within about a minute with no AI calls, and a burst of events makes one refresh | partly | flow-status-sync | tests/test_cloudflare.py › test_cli_publishes_status_and_text_and_deploys_the_page_only_when_it_changed; page/test/worker.test.ts › the page from KV; .github/workflows/status-sync.yml concurrency |  |
| H1.9 | building and review are no longer labels, and needs you comes off by itself when the owner replies without the Claude Code footer | not started | flow-status-sync |  |  |
| H1.10 | A PR labelled ready squash-merges itself once every check is green and the branch is up to date, and the deploys that run after a merge still run | not started | flow-status-sync |  |  |
| H1.11 | The owner's own issue comments are relayed to open PRs that mention the issue, like Grok's and Sunny's | not started | flow-status-sync |  |  |
