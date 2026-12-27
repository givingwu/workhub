# Reporting a security issue

Use [GitHub private reporting](https://github.com/givingwu/workhub/security/advisories/new). If the form is unavailable, open an issue asking for a private contact. Leave out technical details until you have a private channel.

Include the affected commit, operating system, the smallest example you can reproduce with a disposable repository, and what access you expected. Never attach a Workhub database, CLI credentials or a real checkout.

Workhub is designed for one user on a trusted computer. Keep the server on loopback. Review the repository, model, tools and check commands before confirming a run. Commands can execute code from the checkout with local privileges. Treat run history, diffs, logs and worktrees as private.

## Draft delivery

Local runs do not publish changes. Only enable drafts for a repository where you are authorized to push and trigger CI. Check the branch, file list, public description and acceptance criteria before starting. A draft can trigger remote automation even if nobody merges it. If delivery is interrupted, inspect the remote branch and pull or merge request before trying again. Review exported reports for sensitive details before sharing.
