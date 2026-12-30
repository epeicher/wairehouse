/** Areas 1 to 4: what the code itself looks like. */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseScript, phpCatches, phpSignatures } from './parse.mjs';
import { BEST, record, recordByLanguage } from './results.mjs';
import { captures, folders, git, isPhp, read, rows, run, save, source, tool, unique } from './workspace.mjs';

const LIZARD = 'lizard@1.26.2';
const scripts = () => source.code.filter( ( file ) => ! isPhp( file ) );
const phpFiles = () => source.code.filter( isPhp );

/** Lists the lines of some files that match a pattern, as "file:line text". */
const grep = ( files, pattern ) => files.flatMap( ( file ) => read( file ).split( '\n' )
	.map( ( line, index ) => pattern.test( line ) && `${ file }:${ index + 1 } ${ line.trim() }` ).filter( Boolean ) );

/* ---------- 1. Size and shape ---------- */

export async function size() {
	recordByLanguage( '1.1', source.code, ( file ) => {
		const lines = read( file ).split( '\n' ).length - 1;
		return lines > 600 && `${ file } ${ lines } lines`;
	} );

	save( 'logs/code-files.txt', source.code );
	const languages = [ 'typescript', 'javascript', 'php' ].flatMap( ( name ) => [ '-l', name ] );
	const csv = await run( 'uvx', [ LIZARD, '-Ens', ...languages, '--csv', '-f', path.join( folders.out, 'logs/code-files.txt' ) ] );
	const functions = rows( csv ).map( ( row ) => {
		const [ , file, name, line ] = row.match( /^[^"]*"[^"]*","([^"]*)","((?:[^"]|"")*)","(?:[^"]|"")*",(\d+),/ );
		const cells = row.split( ',' );
		return { file, name, line, paths: +cells[ 1 ], lines: +cells[ 4 ], depth: +cells.at( -1 ) };
	} );
	for ( const [ id, unit, limit ] of [ [ '1.2', 'lines', 60 ], [ '1.3', 'paths', 10 ], [ '1.4', 'depth', 3 ] ] ) {
		recordByLanguage( id, functions.toSorted( ( a, b ) => b[ unit ] - a[ unit ] ),
			( one ) => one[ unit ] > limit && `${ one.file }:${ one.line } ${ one.name }, ${ unit }: ${ one[ unit ] }`, ( one ) => one.file );
	}
}

/* ---------- 2. Boundaries ---------- */

export async function boundaries() {
	const phpState = /^\s*static \$|\$GLOBALS\[[^\]]+\]\s*=[^=]/m;
	recordByLanguage( '2.3', source.code, ( file ) => ( isPhp( file ) ? phpState.test( read( file ) ) : parseScript( file ).hasState ) && file );

	const log = await git( 'log', '--first-parent', '-n', '200', '--format=@%h %s', '--name-only', '--', 'src', 'includes', 'apps', ':!*.test.ts' );
	const changes = log.split( /^@/m ).slice( 1 ).map( ( change ) => {
		const [ title, ...files ] = rows( change );
		return { title, features: unique( files.map( ( file ) => file.split( '/' )[ 1 ].replace( /\.[a-z]+$/, '' ) ) ) };
	} );
	record( '2.4', { '': {
		total: changes.length,
		failing: changes.filter( ( { features } ) => features.length > 5 )
			.map( ( { title, features } ) => `${ title }: ${ features.length } folders (${ features.join( ', ' ) })` ),
	} } );

	const madge = createRequire( path.join( folders.clone, 'package.json' ) )( 'madge' );
	const graph = ( await madge( [ 'src', 'apps' ].map( ( folder ) => path.join( folders.clone, folder ) ), {
		baseDir: folders.clone,
		tsConfig: path.join( folders.clone, 'tsconfig.json' ),
		fileExtensions: [ 'ts' ],
		excludeRegExp: [ /\.(test|d)\.ts$/, /(^|\/)tests\// ],
		detectiveOptions: { ts: { skipTypeImports: true } },
	} ) ).obj();
	const modules = Object.keys( graph ).filter( ( one ) => one.endsWith( '.ts' ) ); // Some import a stylesheet.
	record( '2.1', { '': { total: modules.length, failing: modules.filter( ( one ) => isInLoop( graph, one ) ) } } );
	record( '2.2', { '': {
		total: modules.length,
		failing: modules.filter( ( one ) => graph[ one ].length > 15 ).sort( ( a, b ) => graph[ b ].length - graph[ a ].length )
			.map( ( one ) => `${ one } imports ${ graph[ one ].length } modules` ),
	} } );
}

/** Follows the imports of a module and says whether they lead back to it. */
function isInLoop( graph, module ) {
	const seen = new Set();
	const next = [ ...graph[ module ] ];
	while ( next.length ) {
		const one = next.pop();
		if ( one === module ) {
			return true;
		}
		if ( ! seen.has( one ) ) {
			seen.add( one );
			next.push( ...( graph[ one ] ?? [] ) );
		}
	}
	return false;
}

/* ---------- 3. Copies and leftovers ---------- */

export async function copies() {
	const files = [ ...source.code, ...source.tracked.filter( ( file ) => /^(src|apps|includes|assets\/css)\/.*\.css$/.test( file ) ) ];
	// On its own it skips every file with more than 1,000 lines or 100 KB, and the two scripts that .gitignore lets through.
	await run( tool( 'jscpd' ), [ '--min-lines', '10', '--min-tokens', '70', '--max-lines', '1000000', '--max-size', '100mb', '--no-gitignore',
		'--format', 'typescript,javascript,php,css', '--reporters', 'json', '--output', path.join( folders.out, 'logs' ), '--silent', ...files ] );
	const { duplicates, statistics } = JSON.parse( fs.readFileSync( path.join( folders.out, 'logs/jscpd-report.json' ), 'utf8' ) );
	if ( statistics.total.sources !== files.length ) {
		throw new Error( `jscpd read ${ statistics.total.sources } files of ${ files.length }` );
	}
	const copied = new Set();
	const addLines = ( { name, start, end } ) => {
		for ( let line = start; line <= end; line++ ) {
			copied.add( `${ name }:${ line }` );
		}
		return `${ name }:${ start }-${ end }`;
	};
	const pairs = duplicates.map( ( { firstFile, secondFile } ) => `${ addLines( firstFile ) } = ${ addLines( secondFile ) }` );
	record( '3.1', { '': { total: statistics.total.lines, count: copied.size, failing: pairs } } );
}

export async function leftovers() {
	const markers = grep( source.handWritten, /\b(TODO|FIXME|HACK|XXX)\b/ );
	record( '3.4', { '': { total: markers.length, failing: markers.filter( ( line ) => ! /#\d+|https?:\/\//.test( line ) ) } }, BEST );

	const exported = scripts().reduce( ( sum, file ) => sum + parseScript( file ).exports, 0 );
	record( '3.2', { JS: { total: scripts().length + exported, failing: await unusedScripts() }, PHP: unusedPhp() } );
}

/** Asks Knip, with its own configuration plus the entry points that only vite.config.js names. */
async function unusedScripts() {
	const own = path.join( folders.clone, source.tracked.find( ( file ) => /^knip\.(json|config\.js)$/.test( file ) ) );
	const { default: config } = await import( pathToFileURL( own ), own.endsWith( '.json' ) ? { with: { type: 'json' } } : {} );
	const entries = unique( captures( read( 'vite.config.js' ), /((?:src|apps)\/[\w/.-]+\.(?:ts|js))/g ) );
	const file = path.join( folders.clone, 'knip.rubric.json' );
	fs.writeFileSync( file, JSON.stringify( { ...config, ignoreExportsUsedInFile: true, entry: [ ...config.entry, ...entries ] } ) );
	const found = JSON.parse( await run( tool( 'knip' ),
		[ '-c', file, '--no-progress', '--include', 'files,exports,types', '--reporter', 'json' ], { ok: [ 0, 1 ] } ) );
	return [ ...found.files, ...found.issues.flatMap( ( issue ) =>
		[ ...issue.exports, ...issue.types ].map( ( one ) => `${ issue.file }:${ one.line } ${ one.name }` ) ) ];
}

/** Finds the PHP functions (not methods) whose name appears only once: where they are declared. */
function unusedPhp() {
	const declared = new Map( phpFiles().flatMap( ( file ) =>
		captures( read( file ), /^\s*function\s+&?(\w+)/gm ).map( ( name ) => [ name, file ] ) ) );
	const mentions = new Map();
	const places = /^(includes|apps|docs|tests\/phpunit|extensions|bin)\/.*\.(php|md|ts|js|json|sh)$|^desktop-mode\.php$/;
	for ( const file of source.tracked.filter( ( one ) => places.test( one ) ) ) {
		for ( const [ word ] of read( file ).replace( /^.*@covers.*$/gm, '' ).matchAll( /\w+/g ) ) {
			if ( declared.has( word ) ) {
				mentions.set( word, ( mentions.get( word ) ?? 0 ) + 1 );
			}
		}
	}
	const unused = [ ...declared ].filter( ( [ name ] ) => mentions.get( name ) === 1 );
	return { total: declared.size, failing: unused.map( ( [ name, file ] ) => `${ file } ${ name }` ) };
}

/* ---------- 4. Safety nets in the code ---------- */

export async function safetyNets() {
	const catches = source.code.flatMap( ( file ) =>
		( isPhp( file ) ? phpCatches( file ) : parseScript( file ).catches ).map( ( one ) => ( { ...one, file } ) ) );
	const silent = catches.filter( ( one ) => one.silent ).map( ( { file, line } ) => `${ file }:${ line }` );
	record( '4.4', { '': { total: catches.length, failing: silent } }, BEST );

	const optOuts = grep( source.code, /eslint-disable|@ts-(expect-error|ignore|nocheck)|phpcs:(ignore|disable)/ );
	const hasReason = /(eslint-disable|phpcs:(ignore|disable)).* -- \S|@ts-[a-z-]+[ :]+\S/;
	record( '4.3', { '': { total: optOuts.length, failing: optOuts.filter( ( line ) => ! hasReason.test( line ) ) } }, BEST );

	const typescript = scripts().filter( ( file ) => file.endsWith( '.ts' ) );
	const docblocks = ciRuns( /\b(phpstan|psalm)\b/ );
	const signatures = phpFiles().flatMap( ( file ) => phpSignatures( file, docblocks ) );
	record( '4.2', {
		JS: { total: typescript.length, failing: typescript.filter( ( file ) => parseScript( file ).isUntyped ) },
		PHP: { total: signatures.length, failing: signatures.filter( ( one ) => ! one.isTyped )
			.map( ( one ) => `${ one.file }:${ one.line } ${ one.name }` ) },
	} );

	const checked = await checkedFiles();
	record( '4.1', { '': { total: source.handWritten.length, failing: source.handWritten.filter( ( file ) => ! checked.has( file ) ) } } );
}

/** Whether a command that CI runs, directly or through an npm script, matches the pattern. */
function ciRuns( pattern ) {
	const commands = JSON.parse( read( 'package.json' ) ).scripts;
	const ci = read( '.github/workflows/ci.yml' ).replace( /^\s*#.*$/gm, '' );
	return pattern.test( [ ci, ...captures( ci, /\bnpm run ([\w:-]+)/g ).map( ( name ) => commands[ name ] ) ].join( '\n' ) );
}

/** Asks ESLint, PHPCS, the linters for scripts and every type check in `npm run typecheck` which files they read. */
async function checkedFiles() {
	const commands = JSON.parse( read( 'package.json' ) ).scripts;
	const typeChecks = captures( commands.typecheck, /\btsc\b([^&]*)/g );
	const standards = captures( commands[ 'lint:php' ], /--standard=(\S+)/g );
	const [ eslint, linted, phpcs, ...tsc ] = await Promise.all( [
		run( 'npm', [ 'run', '-s', 'lint', '--', '-f', 'json' ], { ok: [ 0, 1 ] } ),
		commands[ 'lint:scripts' ] ? run( 'npm', [ 'run', '-s', 'lint:scripts' ], { env: { PATH: `${ fakeDocker() }:${ process.env.PATH }` } } ) : '',
		Promise.all( [ [], ...standards.map( ( one ) => [ `--standard=${ one }` ] ) ].map( ( options ) =>
			run( 'vendor/bin/phpcs', [ '-q', '--report=json', ...options ], { ok: [ 0, 1, 2 ] } ) ) ),
		...typeChecks.map( ( options ) => run( tool( 'tsc' ), [ ...options.trim().split( /\s+/ ), '--listFilesOnly' ] ) ),
	] );
	const files = [ ...JSON.parse( eslint ).map( ( one ) => one.filePath ), ...rows( linted ),
		...phpcs.flatMap( ( one ) => Object.keys( JSON.parse( one ).files ) ), ...tsc.flatMap( rows ) ];
	return new Set( files.map( ( file ) => path.relative( folders.clone, path.resolve( folders.clone, file ) ) ) );
}

/** A folder with a `docker` that only prints its arguments, one per line: the linters that run in a container name the files there. */
function fakeDocker() {
	const folder = path.join( folders.clone, 'node_modules/.fake-docker' );
	fs.mkdirSync( folder, { recursive: true } );
	fs.writeFileSync( path.join( folder, 'docker' ), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 } );
	return folder;
}
