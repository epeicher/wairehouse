/** Area 8: the docs and the rulebook, plus the list for 3.3, which starts from what comments and docs say. */
import { record } from './results.mjs';
import { captures, isPhp, read, run, save, source, tool, unique } from './workspace.mjs';

export async function docs() {
	const docText = source.docs.map( read ).join( '\n' );
	const names = publicNames();
	record( '8.1', { '': { total: names.length, failing: names.filter( ( name ) => ! isNamed( name, docText ) ) } } );

	longRules();
	const hardRules = read( 'AGENTS.md' ).match( /^## Hard rules\n([\s\S]*?)^## /m )[ 1 ];
	save( 'by-hand/8.3.txt', captures( hardRules, /^### (.*)/gm ) );
	listPairs();

	const broken = await brokenLinks();
	const { mentioned, dead } = deadNames();
	const links = docText.match( /\]\((?!https?:|mailto:)[^)\s]+\)/g ).length;
	record( '8.2', { '': { total: links + mentioned, failing: [ ...broken, ...dead ] } } );
}

/** The hooks and REST routes that the PHP code declares, and the folders one level down. */
function publicNames() {
	const php = source.code.filter( isPhp ).map( read ).join( '\n' );
	return unique( [
		...captures( php, /(?:apply_filters|do_action)(?:_ref_array)?\(\s*'(openstation_\w+)'/g ),
		...captures( php, /register_rest_route\(\s*[^,]+,\s*'([^']+)'/g ),
		...captures( source.tracked.join( '\n' ), /^((?:src|includes|apps)\/[^/\n]+)\//gm ),
	] ).sort();
}

/** Looks for a name in the docs. A route matches however the docs write its parameters: {id}, <id> or :id. */
function isNamed( name, docText ) {
	const pieces = name.split( /\(\?P<\w+>(?:[^()]|\([^()]*\))*\)/ ).map( ( piece ) => piece.replace( /[.*+?^${}()|[\]\\]/g, '\\$&' ) );
	return new RegExp( pieces.join( '[^/`\\s]+' ) + '(?![\\w-])' ).test( docText );
}

function longRules() {
	const sections = source.rules.flatMap( ( file ) => {
		const text = read( file ).replace( /^```[\s\S]*?^```/gm, ( block ) => block.replace( /^#/gm, '' ) );
		return text.split( /^(?=#+ )/m ).filter( ( part ) => part.startsWith( '#' ) ).map( ( section ) => {
			const [ title, ...body ] = section.split( '\n' );
			return { file, title, words: body.join( ' ' ).split( /\s+/ ).filter( Boolean ).length };
		} );
	} );
	const long = sections.filter( ( one ) => one.words > 250 ).sort( ( a, b ) => b.words - a.words );
	record( '8.4', { '': { total: sections.length, failing: long.map( ( one ) => `${ one.words } words: ${ one.file } ${ one.title }` ) } } );
}

/** Lists the lines that say two places must match, for a person to judge. */
function listPairs() {
	const promise = /\b(keep|kept|stay) ([a-z ]* )?in (sync|step|lockstep)|must (match|agree|stay equal|move together)|stay equal on both|mirrors? the (php|server|ts|client)/i;
	const oneSided = /\bcaps\b|capabilit|match \S*\^|match \$\{/i; // "All caps must match", "must match /^[a-z]+$/".
	const places = /^(docs|src|apps|includes|assets\/css|bin)\/|^(phpcs\.xml\.dist|vite\.config\.js|\.eslintrc\.cjs|eslint\.config\.mjs)$/;
	const skipped = /^docs\/(plans|readme-translations|migration)|\.(png|svg|jpg)$/;
	const files = source.tracked.filter( ( file ) => ( places.test( file ) || source.rules.includes( file ) ) && ! skipped.test( file ) );
	save( 'by-hand/3.3.txt', files.flatMap( ( file ) => read( file ).split( '\n' ).flatMap( ( line, index ) => {
		const match = ! oneSided.test( line ) && line.match( promise );
		return match ? [ `${ file }:${ index + 1 } ${ line.slice( Math.max( 0, match.index - 120 ), match.index + 140 ).trim() }` ] : [];
	} ) ) );
}

async function brokenLinks() {
	const log = await run( tool( 'remark' ), [ '--no-stdout', '--no-color', '--use', 'remark-validate-links', ...source.docs ], { stream: 'stderr', log: 'remark' } );
	if ( ! source.docs.every( ( file ) => log.includes( file ) ) ) {
		throw new Error( 'remark did not check every file, see logs/remark.txt' );
	}
	let file;
	return log.split( '\n' ).flatMap( ( line ) => {
		file = /^\S+\.md$/.test( line ) ? line : file;
		const [ , place, message ] = line.match( /^\s*(\d+):\S+\s+warning\s+(.*?)\s{2,}/ ) ?? [];
		return place ? [ `${ file }:${ place } ${ message }` ] : [];
	} );
}

/** Finds openstation_ names in the docs that the code does not have. */
function deadNames() {
	// Text that says a thing is planned or gone names it on purpose.
	const missingOnPurpose = /\b(planned|reserved|proposed|upcoming|ahead|yet|phase \d|needed|removed|deprecated|former|formerly|gone|renamed|replaced|no longer)\b/i;
	const mentions = new Map();
	for ( const file of source.docs.filter( ( one ) => ! one.startsWith( 'docs/migration' ) ) ) {
		let skipped = 0; // The level of the heading whose whole section is left out.
		for ( const { line, text } of paragraphs( read( file ) ) ) {
			const level = text.match( /^#+(?= )/ )?.[ 0 ].length;
			if ( level && ( ! skipped || level <= skipped ) ) {
				skipped = missingOnPurpose.test( text ) ? level : 0;
			}
			if ( ! skipped && ! missingOnPurpose.test( text ) ) {
				captures( text, /\b(openstation_[a-z0-9_]*[a-z0-9])\b/g ).forEach( ( name ) => mentions.has( name ) || mentions.set( name, `${ file }:${ line }` ) );
			}
		}
	}

	const places = /^(includes|apps|src|extensions|bin|packages|assets)\/.*\.(php|ts|js|mjs|css|json|sh)$|^desktop-mode\.php$/;
	const code = source.tracked.filter( ( file ) => places.test( file ) ).map( read ).join( '\n' );
	const known = new Set( code.match( /openstation_\w+/g ) );
	const quoted = new Set( captures( code, /['"`]([\w-]+)['"`]/g ) );
	// The code can also put a name together from two strings: 'openstation_app_' and 'unknown_view'.
	const isBuilt = ( name ) => [ ...name.matchAll( /_/g ) ].some( ( { index } ) => quoted.has( name.slice( 0, index + 1 ) ) && quoted.has( name.slice( index + 1 ) ) );
	const dead = [ ...mentions ].filter( ( [ name ] ) => ! known.has( name ) && ! isBuilt( name ) );
	return { mentioned: mentions.size, dead: dead.map( ( [ name, place ] ) => `${ place } ${ name }` ) };
}

/** Splits a Markdown text into headings, paragraphs, list items, table rows and code blocks, with the line each starts on. */
function paragraphs( markdown ) {
	const blocks = [];
	let inCode = false;
	let isNew = true;
	markdown.split( '\n' ).forEach( ( text, index ) => {
		const isFence = /^\s*```/.test( text );
		if ( ! inCode && ( isNew || isFence || /^\s*([-*|]|\d+\.) ?|^#+ /.test( text ) ) ) {
			blocks.push( { line: index + 1, text } );
		} else {
			blocks.at( -1 ).text += '\n' + text;
		}
		inCode = isFence ? ! inCode : inCode;
		isNew = ! inCode && ( isFence || ! text.trim() );
	} );
	return blocks;
}
