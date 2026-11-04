# Issue tracker: GitHub

Issues and specs for this repository live as GitHub issues. Use the gh CLI for all operations.

## Conventions

- Create: gh issue create --title "..." --body "...".
- Read: gh issue view <number> --json number,title,body,labels,comments.
- List: gh issue list --state open --json number,title,body,labels,comments, with appropriate --label and --state filters.
- Link a child issue to a parent with GraphQL addSubIssue. The parent's node ID is issueId and the child's is subIssueId. Verify the link by checking the parent's sub-issues. Do not use the REST sub-issues write endpoint or parent_issue_number on issue creation; either can leave issues unlinked.

~~~powershell
$parentId = gh api repos/<owner>/<repo>/issues/<parent> --jq .node_id
$childId = gh api repos/<owner>/<repo>/issues/<child> --jq .node_id
gh api graphql -f query='mutation($i:ID!,$s:ID!){addSubIssue(input:{issueId:$i,subIssueId:$s}){subIssue{number url} issue{number}}}' -F i=$parentId -F s=$childId
gh api repos/<owner>/<repo>/issues/<parent>/sub_issues --jq length
~~~

- Blocking: GitHub's native issue dependencies are the canonical, UI-visible representation. Add one with gh issue create --blocked-by <number>, or edit with gh issue edit <child> --add-blocked-by <blocker>. On older gh versions, the REST dependency endpoint needs the blocker's numeric database id from gh api repos/<owner>/<repo>/issues/<blocker> --jq .id, not its issue number or node ID. If dependencies aren't available, put Blocked by: #<n> at the top of the child body. A ticket is unblocked when every blocker is closed.
- Count open blockers with gh api repos/<owner>/<repo>/issues/<number> --jq .issue_dependencies_summary.blocked_by. Alternatively, filter closed blockers from gh issue view <number> --json blockedBy with jq.
- Comment: gh issue comment <number> --body "...".
- Apply or remove labels: gh issue edit <number> --add-label "..." or --remove-label "...".
- Close: post the explanation with gh issue comment, then run gh issue close.

Infer the repository from git remote; gh does this automatically inside a clone. Before creating an issue, confirm the target with gh repo view --json nameWithOwner. File issues only in the user's repository, never mattpocock/skills.

## Pull requests as a triage surface

**PRs as a request surface: no.** If this is deliberately changed to yes, triage PRs with gh pr equivalents. GitHub shares one number space across issues and PRs, so resolve a bare #number with gh pr view first, then fall back to gh issue view.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read the issue with gh issue view as described above.

## Wayfinding operations

Used by /wayfinder. The map is one issue with child issues as tickets.

- Map: one issue labelled wayfinder:map, holding the Notes / Decisions-so-far / Fog body.
- Child ticket: create it as a sub-issue of the map using GraphQL addSubIssue. If native sub-issues are unavailable, add it to the map's task list and put Part of #<map> at the top of the child body. Use wayfinder:research, wayfinder:prototype, wayfinder:grilling, or wayfinder:task as appropriate. Once claimed, assign it to the driving developer.
- Blocking: use native GitHub issue dependencies as described above.
- Frontier: list the map's open child issues, then exclude any with an open blocker or assignee; the first remaining ticket in map order is next.
- Claim: assign the ticket with gh issue edit <number> --add-assignee @me.
- Resolve: comment with the answer, close the issue, then append a context pointer to the map's Decisions-so-far.
