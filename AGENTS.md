# GitHub sub-issues

Link issues with GraphQL addSubIssue. The REST write endpoint POST /issues/{parent}/sub_issues can return 404, and parent_issue_number on issue creation can silently leave the issue unlinked.

~~~powershell
gh api graphql -f query='mutation($i:ID!,$s:ID!){addSubIssue(input:{issueId:$i,subIssueId:$s}){subIssue{number url} issue{number}}}' -F i=$(gh api repos/<owner>/<repo>/issues/<parent> --jq .node_id) -F s=$(gh api repos/<owner>/<repo>/issues/<child> --jq .node_id)
~~~

The parent is issueId and the child is subIssueId. Verify the link with gh api repos/<owner>/<repo>/issues/<parent>/sub_issues --jq length.

## Agent skills

### Issue tracker

Issues and specs live in this repository's GitHub Issues. Use the gh CLI. See docs/agents/issue-tracker.md.

### Triage labels

Use the five canonical triage labels configured for this repository. See docs/agents/triage-labels.md.

### Domain docs

This is a single-context repository. See GLOSSARY.md and docs/adr/ as domain documentation when present. See docs/agents/domain.md.
