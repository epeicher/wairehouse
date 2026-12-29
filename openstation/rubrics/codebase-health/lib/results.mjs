/** The scale of the rubric, the scores of this run and the report. */
import fs from 'node:fs';
import path from 'node:path';
import { folders, isPhp, rows, save, source } from './workspace.mjs';

const AREAS = {
	'1. Size and shape': [ 'Long files', 'Long functions', 'Branchy functions', 'Deep nesting' ],
	'2. Boundaries': [ 'Import cycles', 'Heavy importers', 'Hidden state', 'Changes that spill' ],
	'3. Copies and leftovers': [ 'Copied lines', 'Unused code', 'Lists matched by hand', 'Loose TODOs' ],
	'4. Safety nets in the code': [ 'Unchecked files', 'Untyped code', 'Unexplained opt-outs', 'Silent failures' ],
	'5. Tests': [ 'Under-tested files', 'Under-tested hotspots', 'Tests that cannot fail', 'Untested permission checks' ],
	'6. Build and delivery': [ 'Optional checks', 'Broken setup steps', 'Red trunk', 'Slow feedback' ],
	'7. Dependencies': [ 'Far behind', 'Vulnerable', 'Unpinned downloads', 'Unwatched manifests' ],
	'8. Docs and rules': [ 'Undocumented names', 'Dead references', 'Unenforced rules', 'Rules too long to use' ],
	'9. Changes and people': [ 'Oversized changes', 'Unreviewed changes', 'Unexplained changes', 'One-person folders' ],
};
const BY_HAND = [ '3.3', '6.1', '6.2', '7.3', '8.3' ];
const LIMITS = [ 0.02, 0.05, 0.12, 0.25, 0.5 ]; // Each share of failing items that is not passed is worth a point.
export const BEST = LIMITS.length;

const results = new Map(); // id → { parts, score } or { error }
const notes = [];
export const note = ( text ) => notes.push( text );

/** The one scale of the rubric. `empty` is the score when there is nothing to count. */
function scoreOf( failing, total, empty ) {
	if ( ! total ) {
		return empty;
	}
	const score = LIMITS.filter( ( limit ) => failing / total <= limit ).length;
	// One item moves the share of a short list too far, so there each one costs a point at most.
	return total < 50 && failing * 2 < total ? Math.max( score, BEST - failing ) : score;
}

/**
 * Stores the score of a criterion and saves the items that fail.
 *
 * `groups` has one entry per language, or a single one named '': { failing: [ … ], total }.
 * `count` replaces the length of the list when one line of it stands for several items.
 */
export function record( id, groups, empty = 0 ) {
	const parts = Object.entries( groups ).map( ( [ label, { failing, total, count = failing.length } ] ) => {
		save( `failing/${ id }${ label ? '-' + label.toLowerCase() : '' }.txt`, failing );
		return { label, count, total, share: total ? count / total : 0, score: scoreOf( count, total, empty ) };
	} );
	results.set( id, { parts, score: Math.min( ...parts.map( ( part ) => part.score ) ) } );
}

/** Records a criterion that scores JavaScript and PHP apart. `describe` returns the line for an item that fails. */
export function recordByLanguage( id, items, describe, fileOf = ( item ) => item ) {
	const group = ( list ) => ( { total: list.length, failing: list.map( ( item ) => describe( item ) ).filter( Boolean ) } );
	record( id, {
		JS: group( items.filter( ( item ) => ! isPhp( fileOf( item ) ) ) ),
		PHP: group( items.filter( ( item ) => isPhp( fileOf( item ) ) ) ),
	} );
}

/** Runs one block of measurements. If it breaks, its criteria are "not measured" and the others go on. */
export async function attempt( ids, measure ) {
	let outcome = 'done';
	try {
		await measure();
	} catch ( error ) {
		outcome = `NOT MEASURED: ${ error.message }`;
		ids.filter( ( id ) => ! results.has( id ) ).forEach( ( id ) => results.set( id, { error: error.message } ) );
	}
	console.log( `  ${ ids.join( ' ' ) } ${ outcome } (${ Math.round( performance.now() / 1000 ) } s)` );
}

/** Ranks the code files that fail in areas 1 to 5 by changes times criteria failed. */
export function fixFirst() {
	const failed = new Map( source.code.map( ( file ) => [ file, new Set() ] ) );
	for ( const list of fs.readdirSync( path.join( folders.out, 'failing' ) ).filter( ( name ) => /^[1-5]\./.test( name ) ) ) {
		for ( const line of rows( fs.readFileSync( path.join( folders.out, 'failing', list ), 'utf8' ) ) ) {
			failed.get( line.split( /[: ]/ )[ 0 ] )?.add( list.slice( 0, 3 ) );
		}
	}
	const changes = ( file ) => source.changes.get( file ) ?? 0;
	const rank = ( [ file, ids ] ) => ids.size * changes( file );
	save( 'fix-first.txt', [ ...failed ].filter( rank ).sort( ( a, b ) => rank( b ) - rank( a ) ).slice( 0, 50 )
		.map( ( [ file, ids ] ) => `${ String( changes( file ) ).padStart( 3 ) } changes  ${ file }  fails ${ [ ...ids ].sort().join( ' ' ) }` ) );
}

/** Shows a share with one decimal, or two where one would hide which side of a limit it is on. */
function percent( share ) {
	const short = ( 100 * share ).toFixed( 1 );
	return ( LIMITS.includes( short / 100 ) ? ( 100 * share ).toFixed( 2 ) : short ) + '%';
}

const describePart = ( { count, total, share } ) => `${ count } of ${ total }${ total ? ` (${ percent( share ) })` : '' }`;

function describeResult( id ) {
	const { parts, error = 'it did not run' } = results.get( id ) ?? {};
	if ( parts ) {
		return parts.map( ( part ) => `${ part.label } ${ describePart( part ) }`.trim() ).join( ', ' );
	}
	return BY_HAND.includes( id ) ? `judge by hand, from by-hand/${ id }.txt` : `not measured: ${ error.replaceAll( '|', '/' ) }`;
}

/** Lists what moved since an earlier measurement, by percentage, because a score can stay the same through a lot of progress. */
function describeMoves( earlier ) {
	const moves = [ ...results ].flatMap( ( [ id, { parts = [] } ] ) => parts.map( ( part ) => ( {
		id,
		part,
		before: earlier.criteria[ id ]?.parts?.find( ( one ) => one.label === part.label ),
	} ) ) ).filter( ( { part, before } ) => before && percent( before.share ) !== percent( part.share ) );
	const change = ( { part, before } ) => part.share - before.share;
	const list = ( some ) => some.sort( ( a, b ) => Math.abs( change( b ) ) - Math.abs( change( a ) ) ).map( ( { id, part, before } ) => {
		const name = Object.values( AREAS )[ id[ 0 ] - 1 ][ id[ 2 ] - 1 ];
		return `- ${ id } ${ name }${ part.label && `, ${ part.label }` }: ${ describePart( before ) } → ${ describePart( part ) }, score ${ before.score } → ${ part.score }`;
	} );
	const missing = [ ...results.keys() ].filter( ( id ) => ! results.get( id ).parts || ! earlier.criteria[ id ]?.parts ).sort();
	return [ `## Since commit ${ earlier.commit }`, '',
		'Better:', '', ...list( moves.filter( ( one ) => change( one ) < 0 ) ), '',
		'Worse:', '', ...list( moves.filter( ( one ) => change( one ) > 0 ) ), '',
		...( missing.length ? [ `Not compared, because one of the two has no number: ${ missing.join( ', ' ) }.`, '' ] : [] ) ];
}

/** Prints the results sheet and saves it as results.md, and as results.json for the next comparison. */
export function report( commit, earlier ) {
	const table = [ '| Criterion | Items that fail | Score |', '|---|---|---|' ];
	let points = 0;
	let open = 0;
	Object.entries( AREAS ).forEach( ( [ area, names ], areaIndex ) => {
		const ids = names.map( ( _, index ) => `${ areaIndex + 1 }.${ index + 1 }` );
		const scores = ids.map( ( id ) => results.get( id )?.score );
		const missing = scores.filter( ( score ) => score === undefined ).length;
		const sum = scores.reduce( ( total, score ) => total + ( score ?? 0 ), 0 );
		points += sum;
		open += missing;
		table.push( `| **${ area }** | | **${ sum }${ missing ? ' + ?' : '' }** of ${ names.length * BEST } |` );
		ids.forEach( ( id, index ) => table.push( `| ${ id } ${ names[ index ] } | ${ describeResult( id ) } | ${ scores[ index ] ?? '' } |` ) );
	} );
	table.push( `| **Total** | ${ open } criteria still open | **${ points }${ open ? ' + ?' : '' }** of ${ Object.values( AREAS ).flat().length * BEST } |` );

	const date = new Date().toISOString().slice( 0, 10 );
	const text = [ '# OpenStation codebase health', '', `Commit ${ commit }, measured on ${ date }.`, '', ...table, '',
		...notes.map( ( one ) => `Note: ${ one }\n` ), ...( earlier ? describeMoves( earlier ) : [] ) ].join( '\n' );
	save( 'results.md', text );
	save( 'results.json', JSON.stringify( { commit, date, criteria: Object.fromEntries( results ) }, null, '\t' ) );
	console.log( '\n' + text );
}
