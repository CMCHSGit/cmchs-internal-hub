# CMCHS Internal Hub — read this first

internal.chsnz.co.nz: the hub home page (`apps/hub`, which also holds the shell
every section runs in; it has its own `CLAUDE.md`) and the tools under it (schedule,
maintenance, service orders, SimproSync, Ansur, admin settings, and the demo
tracker at /equipment/, `apps/equipment`, which has its own `CLAUDE.md`; so do Asks,
the Test Bench and Simpro Asset Sync, `apps/simprosync`). **Settings and
notifications** (every setting's store, every push and email, their switches) are
mapped in `apps/settings/CLAUDE.md`: read it before adding either. How it is put
together, run locally and deployed is in `README.md`; the wider history and
traps are in `chs-equipment/PROJECT-CONTEXT.md`.

**Everything is being merged into one app from this repo:** read
`INTEGRATION-PLAN.md` before building anything. It says where new work goes,
which links between tools must keep working, and how to work while things move.

## Working agreements

Several people work on these repos with Claude, often at the same time.

- **Pull before you start, and again before you commit.**
- **Changes reach `main` through a pull request** (branch ruleset "main: reviewed
  changes, no force-push"; checks required since 16 Nov 2026): a direct push is refused
  (`GH013`) unless it comes from a repository admin. Verify first: `npm run build`
  passes and the tests pass (`npm test -w apps/schedule`, `npm test -w apps/hub`, plus the
  app's own, e.g. `npm test --prefix apps/testbench`). Then
  `git push origin HEAD:refs/heads/<short-branch-name>` (the working tree is shared,
  so do not switch branches or stash), `gh pr create --base main`, and bind the PR
  (ccd_pr tools). **No human approval is needed for an ordinary change:** two checks
  must pass ("Build and test", which builds the site and runs every app's tests, and
  "Owner approval for sensitive files", which passes at once), and then the PR can merge
  itself: `gh pr merge <n> --auto --squash` (the ccd_pr auto-merge setting does the same).
  **A PR that touches `.github/`, `rules/`, `backend/`, `scripts/` (an app's own too), `shared/firebase.js`,
  `session.js`, `proxy.js` or `jobReport.mjs`, `apps/hub/src/sw.js`, a build config, a `package.json` / lock file, or
  what the timed scripts import (the list is in `.github/CODEOWNERS`) is held** until someone other than its author approves it
  (`.github/workflows/pr-owner-gate.yml`); the owner can instead merge it with an admin
  override (`gh pr merge --admin`). Do not use the override for these yourself unless the
  user told you to for that PR. **Merging deploys the whole site** through GitHub Actions
  within a couple of minutes: after it, check the live page actually shows the change. A
  commit made on local `main` and pushed this way is the same commit after a
  merge, so `git pull` afterwards is clean.
- **The demo tracker is `apps/equipment`** (read its `CLAUDE.md` first). `/demo/`
  forwards every visit there, old links included (`apps/demo/build.mjs`); the old tracker in `chs-equipment`
  is retired (tag `old-tracker-final`) and is never changed.
- **Secrets never go in the repo, a commit message or the chat.** The repo is
  public. The `VITE_*` values live in Actions secrets and a local `.env`
  (never committed). Logs and messages give counts only — never names, emails
  or addresses.
- **Keep the service worker's precache small.** Phones download all of it on
  install; big or rarely used files go in `globIgnores` in `scripts/build.mjs`.
- **Database rules are in `rules/`** (Firestore: `rules/firestore.rules`, which has the
  demo tracker's data since 4 Nov 2026; its old, frozen Realtime Database:
  `rules/database.rules.json`). A push does not
  publish them: they are pasted, whole, into the Firebase console. Say so when
  a change needs publishing (`rules/README.md`).
- **The back end is in `backend/`** (the Apps Script proxy and nightly backup,
  Tile sync). `clasp push` does not make Apps Script code live: `git pull`, push,
  then `clasp deploy -i <id>` and check the live `/exec` address, exactly as in
  `backend/README.md`. This has bitten twice.
- **Every change to data logs one line to the activity log** (`shared/activity.js`, "Activity log" in
  `README.md`): say what was done in words, never private content (ask titles, comment text, pay, keys).
- **Ask before anything people would notice and can't undo:** deleting data,
  changing rules, anything that signs people out.
