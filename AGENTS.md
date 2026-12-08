# Agent guidelines

## Before building

- When requirements are unclear, ask rather than assume.
- Keep asking questions about a feature until you know enough to build it: what it should do, who uses it, edge cases, and how it fits with existing code. Then summarize your understanding and confirm before writing code.

## Pull request size

- Keep each pull request to about 500 inserted lines or fewer, counting production code and tests together.
- Lockfiles, generated code, and snapshots don't count toward the 500 lines, but the PR description should mention them.
- When a feature will go over that, plan the split before writing code. Break it at logical layers, for example backend (schema, data access), middleware (API, business logic), then frontend (UI).
- Each PR in a split must stand on its own: it builds, passes its tests, includes the tests for its own code, and is safe to merge alone.
- When a feature is split, each PR description lists the full plan and links the previous and next PRs.
