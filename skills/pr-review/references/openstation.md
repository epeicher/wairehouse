# OpenStation: BEFORE / AFTER recipes

Repo: `WordPress/openstation` (the local `origin` may still say `desktop-mode`; spell the repo out for `gh api`). Rules of the house live in `AGENTS.md` — re-read it on long-lived branches.

## Two environments, two worktrees

Each worktree runs its own wp-env stack on its own port. Never verify on the shared Core checkout (:8889).

| Role | Worktree | Port | Points at |
|---|---|---|---|
| AFTER | the session's worktree | e.g. 8893 | `gh pr checkout N` |
| BEFORE | a dedicated worktree (e.g. `.claude/worktrees/qa-before-trunk`) | e.g. 8899 | `git checkout --detach origin/trunk` |

Login on both: `admin` / `password` (local only).

Switching code:

```bash
# BEFORE → latest trunk
git -C <before-worktree> fetch -q origin trunk && git -C <before-worktree> checkout -q --detach origin/trunk
# AFTER → the PR (clean tree first)
gh pr checkout N --repo WordPress/openstation
# build both (fresh worktrees may need `npm install` / `composer install` first)
npm run build
```

Bundles are versioned by file mtime, so a reload picks up a rebuild — but an already-open tab keeps the old JS. Tell the user to hard-reload (Cmd+Shift+R) after every rebuild.

## Bringing the stacks up

If `curl` returns `000` and `docker ps` cannot reach the socket, OrbStack is not running:

```bash
open -a OrbStack   # then wait for `docker info`
docker ps -a --format '{{.Names}}\t{{.Status}}\t{{.Ports}}' | grep wp-env
# containers are wp-env-<worktree>-<hash>-{mysql,wordpress,cli}-1
docker start <...>-mysql-1 && sleep 5 && docker start <...>-wordpress-1 <...>-cli-1
```

Docker and localhost need the sandbox lifted (`dangerouslyDisableSandbox`).

## Seeding and checking data

Write a PHP seed, copy it in, run it on both stacks so they match:

```bash
docker cp seed.php <stack>-cli-1:/tmp/seed.php && docker exec <stack>-cli-1 wp eval-file /tmp/seed.php
```

- Mark seeded rows (e.g. content prefixed `QA <pr>:`) and ship a reset script that deletes by that marker before re-seeding.
- Per-user OpenStation settings live in user meta `desktop_mode_os_settings` (an array). Native-window opt-ins are keys there (`nativeCommentsEnabled`, `nativePostsEnabled`, `nativePagesEnabled`, …); set them in the seed rather than clicking through Preferences.
- Confirm outcomes at the source: `wp comment get <id> --fields=comment_approved`, `wp user meta get 1 desktop_mode_os_settings --format=json`.
- REST checks from the shell page use `wp.os.fetch( url, init, { silent: true } )` — it carries the REST nonce; raw `fetch` gets a 401.

## Driving the shell

- Setup may be scripted (`wp.os.windowManager.closeAll()`, `wp.os.openWindow( id, { params: { tab: 'new' } } )`, `wp.os.openOsSettings()`, `windowManager.openChild( ownerId, cfg )`, `windowManager.focus( win )`). The interaction under test is a real click.
- Show Desktop: right-click the wallpaper → "Show desktop" (again to undo).
- Restoring a window: click its dock tile. Minimize: the title-bar "–".
- A restored session brings windows back in their saved tab/state — a cheap way to test "after reload" paths (open on a tab, navigate away, come back).
- Per-frame sampler for stacking bugs:
  ```js
  window.qaSample = ( ms = 1500 ) => new Promise( ( res ) => { const out = []; const t0 = performance.now(); const tick = () => { const t = performance.now() - t0; out.push( [ ...document.querySelectorAll( '.os-window' ) ].map( ( w ) => ( { id: w.id, z: +getComputedStyle( w ).zIndex, cls: w.className } ) ) ); if ( t < ms ) requestAnimationFrame( tick ); else res( out ); }; requestAnimationFrame( tick ); } );
  ```
  Arm it, click, then `await` it.

## Things that have fooled reviews here

- **Component props assigned before upgrade.** On a branch without #1001, a restored Posts window on "Add Post" left `<os-tabs>` with an own data property `value` that shadowed the reactive accessor: tab clicks changed `value` but never repainted. Looked like the PR's bug; trunk had already fixed it. Merging trunk fixed it.
- **Stale tab after a rebuild** produced a "blank editor" report that vanished after a hard reload.
- **Gutenberg's back button** is hidden in a narrow editor iframe; widen the window first.
- **Child windows** (`openChild`) fly with their owner on minimize/restore; any per-window flight behaviour has to hold for the owner + siblings as a group.
- Comments-window parity work: Core's REST controller is the reference for what a read/write path must check (see the "A status is not a permission" section of `AGENTS.md`).
