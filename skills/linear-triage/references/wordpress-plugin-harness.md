# Reproducing server-side behaviour of a WordPress plugin, offline, on several versions

Use this when the ticket is about what a plugin *does* behind the UI: what it syncs, which jobs it queues, what it sends to a remote API. One PHPUnit script drives the plugin through its real hooks, runs once per plugin version, and prints one line of facts per step. Nothing leaves the machine.

For behaviour a merchant sees on screen, use a real site and a browser instead (the project's run/verify skill or QA environment).

## The idea

```
<tmp>/                      mktemp -d, outside the repo
├── config.php              wp-tests-config: isolated SQLite DB per version
├── bootstrap.php           loads WordPress + WooCommerce + the plugin version under test
├── ReproTest.php           the scenario, entered through real hooks
├── content/db.php          SQLite drop-in, with a guard
├── v3111/  v3130/  develop/    one extracted copy of the plugin per version
└── db-v3111/ db-v3130/ db-develop/
```

Run it once per version and compare the output:

```bash
for ref in v3111 v3130 develop; do
  PLUGIN_REF=$ref php -d memory_limit=1G <phpunit> --no-configuration --do-not-cache-result \
    --bootstrap bootstrap.php ReproTest.php > $ref.log 2>&1; echo "$ref: $?"; tail -n 15 $ref.log
done
```

## What you need on the machine

Find these locally before building anything; don't download or install:

- A WordPress install with WooCommerce in its plugins folder, plus the WordPress PHPUnit test library (`tests/phpunit/includes/`). A `wp-env` install directory has both (`WordPress/` and `WordPress-PHPUnit/`).
- A `phpunit` binary and the Yoast PHPUnit polyfills, from any checkout that has them in `vendor/`.
- The SQLite database integration plugin (its `wp-includes/sqlite/db.php`).
- The plugin's `vendor/autoload.php` from the working checkout, for third-party libraries.

## Extract the versions

```bash
git archive 3.11.1 src <main-file>.php <other runtime dirs> | tar -xf - -C <tmp>/v3111
git archive origin/develop src <main-file>.php <other runtime dirs> | tar -xf - -C <tmp>/develop
git rev-parse origin/develop        # the SHA goes in the findings
```

The user's working tree is never checked out to a tag. Third-party libraries come from the working checkout's `vendor/`, so check `git diff --stat <oldest tag> HEAD -- composer.lock`; if dependencies changed in a way that matters, say so in the findings.

## config.php: a database that cannot be a real one

The WordPress test installer **drops and recreates tables** in whatever database the config names. Point it at a throwaway SQLite file and make the drop-in refuse anything else:

```php
// config.php
define( 'ABSPATH', '<wp-root>/' );
define( 'WP_CONTENT_DIR', __DIR__ . '/content' );
define( 'WP_HTTP_BLOCK_EXTERNAL', true );
define( 'DB_ENGINE', 'sqlite' );
define( 'DB_PATH', __DIR__ . '/db-' . getenv( 'PLUGIN_REF' ) . '/unittest.sqlite' );
define( 'DB_NAME', 'repro' ); define( 'DB_HOST', 'invalid.invalid' ); define( 'DB_USER', '' ); define( 'DB_PASSWORD', '' );
define( 'WP_TESTS_DOMAIN', 'test.invalid' ); define( 'WP_TESTS_EMAIL', 'admin@test.invalid' ); define( 'WP_TESTS_TITLE', 'Repro' );
define( 'WP_PHP_BINARY', PHP_BINARY );
define( 'WP_TESTS_PHPUNIT_POLYFILLS_PATH', '<path>/vendor/yoast/phpunit-polyfills' );
$table_prefix = 'wprepro_';
```

```php
// content/db.php
require '<path>/sqlite-database-integration/wp-includes/sqlite/db.php';
if ( ! ( $GLOBALS['wpdb'] instanceof WP_SQLite_DB ) || ! str_starts_with( DB_PATH, dirname( __DIR__ ) . '/db-' ) ) {
	throw new Exception( 'Expected isolated test database' );
}
```

One database per version keeps state from one run out of the next.

## bootstrap.php: load the version you mean to test

```php
define( 'WP_TESTS_CONFIG_FILE_PATH', __DIR__ . '/config.php' );
define( 'TEST_PLUGIN_DIR', __DIR__ . '/' . getenv( 'PLUGIN_REF' ) );
$test_lib = '<wp-phpunit>/tests/phpunit/includes/';
require_once $test_lib . 'functions.php';

tests_add_filter( 'pre_http_request', fn() => new WP_Error( 'disabled', 'offline' ) );
tests_add_filter( 'muplugins_loaded', function () {
	require_once ABSPATH . 'wp-content/plugins/woocommerce/woocommerce.php';
	require '<repo>/vendor/autoload.php';
	$ns = 'Vendor\\Plugin\\Namespace\\';
	// Prepended, so the plugin's own classes come from the extracted version, not the checkout.
	spl_autoload_register( static function ( $class ) use ( $ns ) {
		if ( str_starts_with( $class, $ns ) ) {
			$path = TEST_PLUGIN_DIR . '/src/' . str_replace( '\\', '/', substr( $class, strlen( $ns ) ) ) . '.php';
			if ( is_file( $path ) ) { require_once $path; }
		}
	}, true, true );
} );
tests_add_filter( 'setup_theme', fn() => WC_Install::install() );
require $test_lib . 'bootstrap.php';
echo 'WP ' . $GLOBALS['wp_version'] . ' WC ' . WC_VERSION . ' PHP ' . PHP_VERSION . PHP_EOL;
```

Start the test by asserting where the classes came from. Without this it is easy to "reproduce on three versions" while running the checkout three times:

```php
foreach ( [ Syncer::class, Adapter::class ] as $class ) {
	$this->assertStringStartsWith( TEST_PLUGIN_DIR . '/src/', ( new ReflectionClass( $class ) )->getFileName() );
}
```

## The scenario: real entry points, fake edges

Keep everything between the user's action and the network real. Replace only the edges:

- **The remote API.** Give the plugin's API client an HTTP handler that records every request (method, path, decoded body) and returns the smallest plausible response. Throw on any route you did not expect, so a call you failed to predict fails the run instead of passing silently.
- **The scheduler.** Mock the scheduling interface so queued actions land in an array, then run them inline with `do_action_ref_array( $hook, $args )`. Assert how many were queued.
- **Readiness checks** (connected account, setup complete): stub the one or two methods that gate the path, and name them in the findings.

Then act the way the admin screen does: build the real object (`new WC_Coupon()`, `wc_get_product()`), set `$_POST` with the fields and nonce the screen submits, call `save()`, and let the plugin's own hooks fire. Edit and trash the same object afterwards; create/update/delete paths often disagree.

Simulating another plugin (a multilingual plugin, a payments extension) through its public filters and constants is a simulation. Include a control run without it, and say in the findings that the real plugin was not installed.

## Output: one line of facts per step

After each step print a JSON line with the inputs that varied and what was observed, and append the raw requests to a capture file:

```php
echo json_encode( [ 'stage' => $label, 'targets' => $targets, 'locale' => get_locale(), 'requests' => $pairs, 'status' => $sync_status, 'ids' => $stored_ids ] ) . PHP_EOL;
```

The same lines from each version, side by side, are the evidence. A step that reads identically on all versions is a long-standing behaviour; a step that differs points at the release that changed it. Quote the concrete values in the Linear comment, not the script.

## Afterwards

Leave the temp directory in place until the user has read the findings (they may ask for one more scenario), and mention its path in your reply. Nothing from it goes into the repo.
