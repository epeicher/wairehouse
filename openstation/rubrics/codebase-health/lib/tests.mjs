/** Area 5: runs both test suites and looks at what they cover. */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { note, record, recordByLanguage } from './results.mjs';
import { captures, folders, read, run, source, tool } from './workspace.mjs';

const TESTS_ENV = '--config=.wp-env.tests.json';

const coverage = new Map(); // file → percentage of its executable lines that tests run
let port;
let environment; // The folder that wp-env keeps for this run. Its containers and images are named after it.

export async function tests() {
	const [ js, php ] = await Promise.all( [ javascriptTests(), phpTests() ] );
	record( '5.3', { JS: js, PHP: php } );

	const describe = ( file ) => `${ file } ${ coverage.get( file ).toFixed( 0 ) }%, ${ source.changes.get( file ) ?? 0 } changes`;
	const measured = source.code.filter( ( file ) => coverage.has( file ) ).sort( ( a, b ) => coverage.get( a ) - coverage.get( b ) );
	recordByLanguage( '5.1', measured, ( file ) => coverage.get( file ) < 60 && describe( file ) );

	const hotspots = source.code.filter( ( file ) => source.changes.has( file ) )
		.sort( ( a, b ) => source.changes.get( b ) - source.changes.get( a ) ).slice( 0, 50 ).filter( ( file ) => coverage.has( file ) );
	record( '5.2', { '': { total: hotspots.length, failing: hotspots.filter( ( file ) => coverage.get( file ) < 80 ).map( describe ) } } );
}

/** Mentions the tests that failed for a reason of their own: they are not what 5.3 looks for. */
function noteBroken( language, broken ) {
	if ( broken.length ) {
		note( `${ language } tests that failed (${ broken.length }): ${ broken.map( ( one ) => one.name ).join( ', ' ) }` );
	}
}

/* ---------- JavaScript ---------- */

async function javascriptTests() {
	const plainScripts = source.code.filter( ( file ) => file.endsWith( '.js' ) );
	for ( const file of plainScripts.map( ( one ) => path.join( folders.clone, one ) ) ) {
		// The tests run these through eval(), so without this name the coverage could not tell which file it saw.
		fs.appendFileSync( file, `//# sourceURL=file://${ file }` );
	}

	const folder = path.join( folders.out, 'logs/coverage-js' );
	// The project stops a test after 2 seconds. With everything here running at once, a good test can need longer.
	await run( tool( 'vitest' ), [ 'run', '--testTimeout=30000', '--expect.requireAssertions', '--reporter=json', `--outputFile=${ folder }/tests.json`,
		'--coverage.enabled', '--coverage.provider=v8', '--coverage.reporter=json-summary', `--coverage.reportsDirectory=${ folder }`,
		'--coverage.reportOnFailure', '--coverage.include=src/**/*.ts', '--coverage.include=apps/**/*.ts',
		...plainScripts.map( ( file ) => `--coverage.include=${ file }` ),
		'--coverage.exclude=**/*.test.ts', '--coverage.exclude=**/*.d.ts' ], { ok: [ 0, 1 ], log: 'vitest' } );

	const { total, ...files } = JSON.parse( fs.readFileSync( `${ folder }/coverage-summary.json`, 'utf8' ) );
	for ( const [ file, { lines } ] of Object.entries( files ) ) {
		if ( lines.total ) {
			coverage.set( path.relative( folders.clone, file ), lines.pct );
		}
	}

	const all = JSON.parse( fs.readFileSync( `${ folder }/tests.json`, 'utf8' ) ).testResults.flatMap( ( { name, assertionResults } ) =>
		assertionResults.map( ( { fullName, status, failureMessages } ) => ( {
			name: `${ path.relative( folders.clone, name ) } ${ fullName }`,
			status: /expected any number of assertion/.test( failureMessages[ 0 ] ) ? 'no assertion' : status,
		} ) ) );
	noteBroken( 'JavaScript', all.filter( ( one ) => one.status === 'failed' ) );
	return { total: all.length, failing: all.filter( ( one ) => ! /^(passed|failed)$/.test( one.status ) )
		.map( ( one ) => `${ one.name } (${ one.status === 'no assertion' ? one.status : 'skipped' })` ) };
}

/* ---------- PHP ---------- */

async function phpTests() {
	port = await freePort();
	environment = JSON.parse( await wpEnv( 'status', '--json' ) ).installPath;
	await Promise.all( [
		wpEnv( 'start', '--xdebug=coverage' ),
		run( 'npm', [ 'run', '-s', 'build:apps' ] ), // The one build output that the PHP suite reads.
	] );

	const testFiles = source.tracked.filter( ( file ) => /^tests\/phpunit\/tests\/[^/]+\.php$/.test( file ) );
	for ( const file of testFiles ) {
		// PHPUnit ignores every line a test runs outside the functions that its @covers names.
		fs.writeFileSync( path.join( folders.clone, file ), read( file ).replaceAll( '@covers', '@names' ) );
	}
	fs.mkdirSync( path.join( folders.clone, 'rubric' ) );
	fs.copyFileSync( new URL( 'gates.php', import.meta.url ), path.join( folders.clone, 'rubric/gates.php' ) );
	// All in one process. In five parts at once it takes a quarter of the time, but some tests only work after others, so the coverage comes out lower.
	// PHPUnit only sees --prepend when it comes first.
	await run( tool( 'wp-env' ), [ 'run', TESTS_ENV, 'cli', '--env-cwd=wp-content/plugins/desktop-mode',
		'php', '-d', 'memory_limit=-1', 'vendor/bin/phpunit', '--prepend=rubric/gates.php', '--configuration', 'tests/phpunit/phpunit.xml.dist',
		'--coverage-filter', 'includes', '--coverage-filter', 'apps', '--coverage-filter', 'desktop-mode.php',
		'--coverage-clover', 'rubric/clover.xml', '--log-junit', 'rubric/junit.xml' ], { ok: [ 0, 1, 2 ], log: 'phpunit' } );

	readPhpCoverage( read( 'rubric/clover.xml' ) );
	recordGates( JSON.parse( read( 'rubric/gates.json' ) ), testFiles.map( read ).join( '\n' ) );
	return readPhpTests( read( 'rubric/junit.xml' ) );
}

const wpEnv = ( command, option ) => run( tool( 'wp-env' ), [ command, TESTS_ENV, option ],
	{ env: { WP_ENV_PORT: String( port ) }, log: `wp-env-${ command }` } );

function freePort() {
	return new Promise( ( resolve ) => {
		const server = net.createServer().listen( 0, () => {
			const { port: free } = server.address();
			server.close( () => resolve( free ) );
		} );
	} );
}

function readPhpCoverage( report ) {
	for ( const [ , name, body ] of report.matchAll( /<file name="[^"]*\/plugins\/desktop-mode\/([^"]*)">([\s\S]*?)<\/file>/g ) ) {
		const counts = captures( body, /<line num="\d+" type="stmt" count="(\d+)"/g );
		if ( counts.length ) {
			coverage.set( name, 100 * counts.filter( ( count ) => count > 0 ).length / counts.length );
		}
	}
}

/** A permission check passes when a test was turned away by it, or calls it by name. */
function recordGates( turnedAway, testCode ) {
	const names = Object.keys( turnedAway ).filter( ( name ) => ! name.startsWith( 'tests/' ) ).sort();
	const isTested = ( name ) => turnedAway[ name ] || ( /^\w+$/.test( name ) && new RegExp( `\\b${ name }\\(` ).test( testCode ) );
	record( '5.4', { '': { total: names.length, failing: names.filter( ( name ) => ! isTested( name ) ) } } );
}

function readPhpTests( report ) {
	const cases = [ ...report.matchAll( /<testcase ([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g ) ];
	const all = cases.map( ( [ , attributes, body = '' ] ) => ( {
		name: `${ attributes.match( /\bclass="([^"]*)"/ )[ 1 ] }::${ attributes.match( /\bname="([^"]*)"/ )[ 1 ] }`,
		// PHPUnit also logs an error for a test that checks nothing, or that prints something.
		isBroken: /<(failure|error) type="(?!PHPUnit\\Framework\\(RiskyTest|Output)Error")/.test( body ),
		problem: ( body.includes( '<skipped' ) && 'skipped' ) || ( attributes.includes( 'assertions="0"' ) && 'no assertion' ),
	} ) );
	noteBroken( 'PHP', all.filter( ( one ) => one.isBroken ) );
	return { total: all.length, failing: all.filter( ( one ) => one.problem && ! one.isBroken ).map( ( one ) => `${ one.name } (${ one.problem })` ) };
}

/** Removes everything that phpTests() started. Not with `wp-env cleanup`, which refuses when `wp-env start` was cut short. */
export async function removeContainers() {
	if ( ! environment ) {
		return;
	}
	const project = path.basename( environment );
	await run( 'docker', [ 'compose', '--project-name', project, 'down', '--volumes', '--remove-orphans', '--timeout', '0' ] );
	await run( 'docker', [ 'image', 'rm', '--force', `${ project }-cli`, `${ project }-wordpress` ] );
	fs.rmSync( environment, { recursive: true, force: true } );
}
