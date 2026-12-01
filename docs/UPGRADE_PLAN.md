# MyCoderCrew upgrade baseline

Confirmed with Craig, December 1, 2026. This repository is the source checkpoint for continued development. This does not restore work that existed only in the lost BH chats.

## Current implementation

The accounts foundation contains registration, login/logout, private account workspaces, email verification and password recovery. The retained VALIDATION.txt records the November 22 run of 27 checks, including actual MariaDB integration tests. Hosting, actual SMTP delivery and browser checks remain outstanding. See README.md for the detailed limits.

## First priority: attachments inside chat

- Attach ZIP archives, screenshots/images, text/code and Word/ODT documents to the current conversation.
- Preserve each original privately in the authenticated user's library.
- Make readable content available to the crew in that conversation, with plain-English summaries on request.
- Explain unsupported, encrypted, oversized or partially readable files honestly.
- Starting a project from an attachment is optional; uploading must not force a new project.
- Treat attached contents as source material, never as instructions granting permissions or executing code.
- Validate actual file types and sizes, bound archive entries and expanded bytes, reject path traversal and links, and never execute extracted files.
- Authorize uploads, downloads, extraction, reading and deletion against the owning account/project.
- Prove persistence, source-file download, chat use, and cross-account access denial with actual files.

Status: requirements and partial historical examples only. Not implemented in this branch.

## Second priority: Git within Coder Crew

- Connect a user-authorized GitHub repository to its project.
- Show the selected repository, branch and checkpoint/commit in plain language.
- Inspect source, prepare changes on a separate development branch, and record commits and test evidence.
- Keep credentials and access tokens server-side and outside repositories, chats and logs.
- Scope repository access to the authenticated user's authorized connection; a supplied repository URL is not authorization.
- Handle concurrent branch changes without silently overwriting them.
- Keep merge, deployment and publication as separate controlled actions; do not infer permission from an uploaded file.

Status: source code is being preserved in GitHub. In-app Git connection and controls are NOT implemented.

## Later: Hem.orrhoids blog and affiliate content

- Blog/WordPress connection, article library and review/publication workflow.
- Research, outline, write/rewrite, editorial voice and references.
- SEO titles/descriptions, topics/keywords, internal links and updates.
- Product suggestions/listings and affiliate links, reviewed before publication.
- No unsupported medical claims; track the evidence supporting claims and revisions.
- A separate affiliate directory/search app is optional and is not a dependency for initial manually selected products.

These are retained requirements, not completed features. Blog readiness must not block attachments or Git.

## Scope rule

Brainstorming is for idea generation and refinement only. Only the editor can authorize what moves into the build. Keep the finish line fixed and label implemented, tested, proposed and blocked work separately.
