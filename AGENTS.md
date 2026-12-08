# Agent guidelines

## Before building

- When requirements are unclear, ask rather than assume.
- Keep asking questions about a feature until you know enough to build it: what it should do, who uses it, edge cases, and how it fits with existing code. Then summarize your understanding and confirm before writing code.
- Ask before anything that costs money or signs Matt up for a service, such as API keys, paid plans, or third-party providers.

## Branches

- Name each branch after the GitHub issue it comes from, with the issue number and a short slug, such as `42-household-invites`. Don't name branches after the agent or session.
- If the work has no GitHub issue, use a short descriptive slug instead, such as `docs-branch-naming-rule`.

## Tests

- Tests live only under `test/`, in a folder tree that mirrors `src/`. For example, `src/household/HouseholdScreen.tsx` is tested by `test/household/HouseholdScreen.test.tsx`. Never put test files in `src/`.
- Database tests are the exception: the SQL row-level security checks stay in `supabase/tests/`, next to the migrations they check.

## Pull request size

- Keep each pull request to about 500 inserted lines or fewer, counting production code and tests together.
- Lockfiles, generated code, and snapshots don't count toward the 500 lines, but the PR description should mention them.
- When a feature will go over that, plan the split before writing code. Break it at logical layers, for example backend (schema, data access), middleware (API, business logic), then frontend (UI).
- Each PR in a split must stand on its own: it builds, passes its tests, includes the tests for its own code, and is safe to merge alone.
- When a feature is split, each PR description lists the full plan and links the previous and next PRs.

## Before asking for a merge

- Run the repo's lint, format check, tests, and build locally before pushing, and fix anything that fails.
- Address the automatic reviewer's comments before asking Matt to merge: fix real issues, and reply on the ones you disagree with and explain why.

## Secrets

- Never put secrets in chat messages, commits, or PR text. Public client values, such as a publishable or anon key, are fine. Tokens, passwords, and private keys are not.

## Instructions for Matt

- When Matt needs to do something by hand, give numbered steps with exact menu paths and links, and say where to run any command (for example, Terminal on his Mac).
