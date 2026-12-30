/** The folders of this run, the programs it calls and the files it looks at. */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const GITHUB = 'WordPress/openstation';

export const folders = {}; // checkout (only read), out (the results) and clone (where the work happens)
export const source = {}; // filled by listSource()

/**
 * Runs a program in the clone and returns what it prints. `ok` lists the exit codes that mean it did its job.
 * `log` names a file in logs/ for the output. A program that breaks always leaves one.
 */
export function run( program, args, { ok = [ 0 ], env = {}, cwd = folders.clone, log, stream = 'stdout', timeout } = {} ) {
	return new Promise( ( resolve, reject ) => {
		execFile( program, args, { cwd, env: { ...process.env, ...env }, maxBuffer: 2 ** 30, timeout }, ( error, stdout, stderr ) => {
			const code = error?.code ?? error?.signal ?? 0;
			const worked = ok.includes( code );
			const name = log ?? path.basename( program );
			if ( ( log || ! worked ) && folders.out ) {
				save( `logs/${ name }.txt`, stdout + stderr );
			}
			if ( worked ) {
				resolve( { stdout, stderr }[ stream ] );
			} else {
				const reason = error.signal ? 'it was stopped' : findReason( stderr || stdout );
				reject( new Error( `${ name } ended with ${ code }: ${ reason } (logs/${ name }.txt)` ) );
			}
		} );
	} );
}

/** The line that says what went wrong. It is often not the last one. */
function findReason( output ) {
	const lines = rows( output );
	const reason = lines.find( ( line ) => /✖|error|fail|cannot|denied/i.test( line ) ) ?? lines.at( -1 ) ?? '';
	return reason.trim().slice( 0, 200 );
}

// Not through npx, which takes some of the tools' options for its own.
export const tool = ( name ) => path.join( folders.clone, 'node_modules/.bin', name );
export const git = ( ...args ) => run( 'git', args );

/** Asks GitHub. It sometimes answers a long question with a 502 or a 504, and gets it right the next time. */
export async function gh( ...args ) {
	const ask = async () => JSON.parse( await run( 'gh', args ) );
	for ( let left = 3; left; left-- ) {
		try {
			return await ask();
		} catch ( error ) {
			if ( ! /HTTP 50\d/.test( error.message ) ) {
				throw error;
			}
			await new Promise( ( resolve ) => setTimeout( resolve, 5000 ) );
		}
	}
	return ask();
}

export const read = ( file ) => fs.readFileSync( path.join( folders.clone, file ), 'utf8' );
export const rows = ( text ) => text.split( '\n' ).filter( Boolean );
export const unique = ( list ) => [ ...new Set( list ) ];
export const captures = ( text, pattern ) => [ ...text.matchAll( pattern ) ].map( ( match ) => match[ 1 ] );
export const lineAt = ( text, index ) => text.slice( 0, index ).split( '\n' ).length;
export const isPhp = ( file ) => file.endsWith( '.php' );

/** Writes a file of the results, from a text or from a list of lines. */
export function save( file, content ) {
	const target = path.join( folders.out, file );
	fs.mkdirSync( path.dirname( target ), { recursive: true } );
	fs.writeFileSync( target, Array.isArray( content ) ? content.map( ( row ) => row + '\n' ).join( '' ) : content );
}

/** The moment some months before the measured commit, so a commit gives the same numbers whenever you measure it. */
export async function monthsBefore( months ) {
	const date = new Date( 1000 * await git( 'log', '-1', '--format=%ct' ) );
	date.setUTCMonth( date.getUTCMonth() - months );
	return date.toISOString();
}

/** Every AGENTS.md, and the skills that one of them links to. */
function ruleFiles( tracked ) {
	const guides = tracked.filter( ( file ) => /^(?!extensions\/)(.*\/)?AGENTS\.md$/.test( file ) );
	const skills = guides.flatMap( ( file ) => captures( read( file ), /\]\(([^)\s]+\/SKILL\.md)/g ).map( ( link ) => path.join( path.dirname( file ), link ) ) );
	return tracked.filter( ( file ) => guides.includes( file ) || skills.includes( file ) );
}

/** Works out which files count as code, which as docs, and how often each one changed. */
export async function listSource() {
	const tracked = rows( await git( 'ls-files' ) );
	const rules = ruleFiles( tracked );
	const isCode = ( file ) => ! /\.(test|d)\.ts$/.test( file ) && (
		/^(src|apps)\/.*\.(ts|js)$|^(apps|includes)\/.*\.php$/.test( file ) ||
		[ 'desktop-mode.php', 'assets/js/admin-bar.js', 'assets/js/media-library-enhanced.js' ].includes( file ) );
	const isDoc = ( file ) => ! /^docs\/(plans|readme-translations)\//.test( file ) &&
		( /^docs\/.*\.md$|^(README|REVIEW)\.md$|^includes\/rest\/README\.md$/.test( file ) || rules.includes( file ) );

	const recent = rows( await git( 'log', '--first-parent', `--since=${ await monthsBefore( 6 ) }`, '--format=', '--name-only' ) );
	const changes = new Map();
	recent.forEach( ( file ) => changes.set( file, ( changes.get( file ) ?? 0 ) + 1 ) );

	Object.assign( source, {
		tracked,
		code: tracked.filter( isCode ),
		docs: tracked.filter( isDoc ),
		rules,
		handWritten: tracked.filter( isHandWritten ),
		changes, // file → changes on trunk in the six months before the commit
	} );
}

/** Code in any language, tests and scripts included. */
function isHandWritten( file ) {
	if ( /^(extensions|assets\/vendor|languages|docs|\.claude)\/|\.d\.ts$/.test( file ) ) {
		return false;
	}
	const isScript = () => fs.statSync( path.join( folders.clone, file ) ).isFile() && read( file ).startsWith( '#!' );
	return /\.(ts|mts|js|mjs|cjs|php|css|sh|py)$/.test( file ) || ( ! path.extname( file ) && isScript() );
}
