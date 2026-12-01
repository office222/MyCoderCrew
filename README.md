# MyCoderCrew account foundation — updated development checkpoint

This package extends the supplied Express app with private user accounts and email recovery. It is a separate development copy. It has not changed the live site or sent any real account emails during testing.

## Implemented

- Registration, login, logout, and private per-account project/chat/library storage.
- Salted scrypt password hashes; random sessions stored only as hashes.
- Email verification, resend-verification, and forgotten-password flows.
- Single-use, expiring email links; only token hashes are stored. Verification lasts 24 hours; reset links last 30 minutes.
- Successful password reset revokes existing sessions and all remaining reset links.
- Production requires HTTPS APP_ORIGIN and a configured email sender; unverified users cannot sign in in production.
- Exact-origin checks on API mutations, protected session cookies, no-cache responses, basic per-process account throttling.
- Parameterized SQL, request-scoped state, row locking and closed-request checks.
- No demo records in new accounts. The initial starter project is empty.
- AI failures are reported as failures rather than disguised as generated advice.

## Verified here

The saved validation report records 27 passing Node tests/checks against an isolated MariaDB 11.8.6 server, plus local security tests. Coverage includes registration/login/logout, restricted database credentials, denial of cross-account project access, twelve simultaneous saves, Unicode, persistence after Node restart, expired sessions, migration from the earlier checkpoint, verification and recovery token expiry/reuse, old-session revocation, and concurrent password resets.

Email delivery was captured by a test mail adapter. Your actual SMTP delivery has NOT been tested. The dependency audit reported no known vulnerabilities at this checkpoint.

An optional Playwright browser test is included. Its attempted run was blocked because Chromium could not create sockets under this execution environment's restrictions. Browser behavior, visual layout, and Namecheap startup are NOT verified. Parsing embedded scripts is not a substitute for browser testing.

## Fresh isolated setup

1. Create a NEW dedicated MariaDB/MySQL database and dedicated user. Import schema.sql once into that empty database. Do not import the earlier PostgreSQL schema.
2. Grant the runtime user SELECT, INSERT, UPDATE and DELETE on this database only. Use a separate administrative account for schema installation.
3. Copy .env.example to .env and enter the database, exact HTTPS site origin, and SMTP settings. Keep .env private. Use NODE_ENV=production for the hosted test installation. Development-only testing can explicitly use NODE_ENV=development and an HTTP local origin.
4. Install with npm ci. Run npm test for the local tests. Run npm start, or set the host's environment variables and server.js as its startup file.
5. On an isolated test URL, verify account creation, actual mail delivery, verification, login, logout, reset emails, token reuse and expiry, and access denial between two accounts. Check secure cookies, client-IP/proxy configuration and throttling behind the host's reverse proxy.
6. Review the remaining limitations below before any public rollout.

If an isolated database from the PREVIOUS accounts checkpoint already exists, back it up and use migration-002-email.sql once instead of importing schema.sql. Do not run both. Existing accounts remain unverified until they use the resend-verification flow.

## Integration-test instructions

Integration tests are opt-in and create/drop uniquely named test databases. Use an expendable local MariaDB server with a root test account without a password, never the production server:

    CC_INTEGRATION_DB_PORT=33316 node --test --test-concurrency=1 test/*.test.js

The database integration test launches its own app at ports 33317 and 33318. The main runtime test creates a restricted database user and removes it on completion. Email recovery is tested using an in-memory mail adapter.

For browser tests, additionally set CC_PLAYWRIGHT_MODULE to an installed Playwright index.mjs path and CC_BROWSER_EXECUTABLE to the browser executable path if required. Actual email delivery remains a separate staging check.

## Remaining scope and operating limits

- Hosting, SMTP delivery and browser verification remain outstanding. This is not a production release.
- Invitations, shared-site memberships and administrator permissions are not implemented. Each account has one private workspace.
- Actual uploads, article tools and WordPress publishing remain separate work.
- Per-process IP throttling needs deployment-specific proxy validation and shared limits before multiple app processes or public scale.
- Sessions and email tokens need scheduled cleanup after expiry.
- Workspace row locks can remain held during an AI request. This serializes same-account operations; larger workloads need versioned message/job writes.
- Backups, monitoring, deployment/rollback procedures, and external AI cost controls still need operational setup.
- No default administrator is created, and no external API calls were charged during these tests.
