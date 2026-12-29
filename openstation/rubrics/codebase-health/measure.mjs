#!/usr/bin/env node
/**
 * Measures every criterion of rubric.md that a script can count.
 *
 *     node measure.mjs <checkout> <new folder for the results> [<folder of an earlier measurement>]
 *
 * It clones the commit that is checked out and works on the clone, so the checkout is only read.
 * At the end it removes the clone and the Docker containers it started. What stays in the folder:
 *
 *     results.md      the score of every criterion, and what moved since the earlier measurement
 *     results.json    the same numbers, for the next comparison
 *     failing/        the items that fail, one file per criterion
 *     fix-first.txt   the code files that fail the most and change the most
 *     by-hand/        the lists for the criteria that a person has to judge
 *     logs/           what the tools printed
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { boundaries, copies, leftovers, safetyNets, size } from './lib/code.mjs';
import { docs } from './lib/docs.mjs';
import { delivery, dependencies, people } from './lib/project.mjs';
import { attempt, fixFirst, report } from './lib/results.mjs';
import { removeContainers, tests } from './lib/tests.mjs';
import { folders, git, listSource, read, run } from './lib/workspace.mjs';

// Node gives up on an address after 250 ms, which is too short while everything here downloads at once.
process.env.NODE_OPTIONS = `${ process.env.NODE_OPTIONS ?? '' } --network-family-autoselection-attempt-timeout=10000`.trim();

const TOOLS = [ 'madge@8', 'jscpd@4', 'knip@5', 'remark-cli@12', 'remark-validate-links@13' ];

async function checkNeeds() {
	const needs = [ [ 'uvx', '--version' ], [ 'php', '--version' ], [ 'composer', '--version' ], [ 'docker', 'info' ],
		[ 'gh', 'auth', 'status', '--hostname', 'github.com' ] ];
	await Promise.all( needs.map( ( [ program, ...args ] ) => run( program, args, { cwd: folders.checkout, timeout: 30_000 } ).catch( () => {
		throw new Error( `The measurement needs "${ program } ${ args.join( ' ' ) }" to work, and it does not.` );
	} ) ) );
}

function readEarlier( folder ) {
	const file = path.join( folder, 'results.json' );
	if ( ! fs.existsSync( file ) ) {
		throw new Error( `${ folder } has no results.json. Name the folder of an earlier measurement.` );
	}
	return JSON.parse( fs.readFileSync( file, 'utf8' ) );
}

async function createFolder( out ) {
	if ( fs.existsSync( out ) ) {
		throw new Error( `${ out } already exists. Name a new folder.` );
	}
	const parent = path.dirname( out );
	fs.mkdirSync( parent, { recursive: true } );
	const repository = await run( 'git', [ 'rev-parse', '--show-toplevel' ], { cwd: parent } ).catch( () => '' );
	if ( repository ) {
		throw new Error( `${ out } is inside a git repository. The failing lists say where the weak spots are, so keep them out of one.` );
	}
	fs.mkdirSync( out );
	folders.out = fs.realpathSync( out );
	folders.clone = path.join( folders.out, 'clone' );
}

async function install() {
	await run( 'git', [ 'clone', '-q', '--no-hardlinks', folders.checkout, folders.clone ], { cwd: folders.out } );
	const vitest = JSON.parse( read( 'package-lock.json' ) ).packages[ 'node_modules/vitest' ].version;
	const npm = async () => {
		await run( 'npm', [ 'ci', '--no-audit', '--no-fund' ] );
		// --force, because a tool may not accept the TypeScript version of the project yet. Both keep the one they need.
		await run( 'npm', [ 'install', '--no-save', '--force', '--no-audit', '--no-fund', `@vitest/coverage-v8@${ vitest }`, ...TOOLS ] );
	};
	await Promise.all( [ npm(), run( 'composer', [ 'install', '-q' ] ) ] );
}

async function removeAll() {
	await removeContainers().catch( ( error ) => console.error( `Some containers may still be there: ${ error.message }` ) );
	fs.rmSync( folders.clone, { recursive: true, force: true } );
}

let cleaning;
const cleanUp = () => ( cleaning ??= removeAll() ); // Ctrl-C and the end of the run can both ask for it.

const [ checkout, out, before ] = process.argv.slice( 2 );
if ( ! checkout || ! out ) {
	console.error( 'Usage: node measure.mjs <checkout> <new folder for the results> [<folder of an earlier measurement>]' );
	process.exit( 1 );
}
folders.checkout = path.resolve( checkout );
let earlier;
try {
	earlier = before && readEarlier( before );
	await checkNeeds();
	await createFolder( path.resolve( out ) );
} catch ( error ) {
	console.error( error.message );
	process.exit( 1 );
}

if ( process.platform === 'darwin' ) {
	// A Mac that nobody touches can fall asleep within the minute, and that breaks the run and Docker with it.
	spawn( 'caffeinate', [ '-i', '-w', String( process.pid ) ], { stdio: 'ignore' } ).unref();
}
for ( const signal of [ 'SIGINT', 'SIGTERM' ] ) {
	process.once( signal, () => {
		console.log( 'Stopping. Removing the clone and the containers takes a few seconds.' );
		cleanUp().finally( () => process.exit( 130 ) );
	} );
}
try {
	await install();
	await listSource();
	const commit = ( await git( 'log', '-1', '--format=%h of %cs' ) ).trim(); // Such as "09ef9935 of 2026-12-23".
	console.log( `Measuring ${ commit }` );
	await Promise.all( [
		attempt( [ '1.1', '1.2', '1.3', '1.4' ], size ),
		attempt( [ '2.1', '2.2', '2.3', '2.4' ], boundaries ),
		attempt( [ '3.1' ], copies ),
		attempt( [ '3.2', '3.4' ], leftovers ),
		attempt( [ '4.1', '4.2', '4.3', '4.4' ], safetyNets ),
		attempt( [ '5.1', '5.2', '5.3', '5.4' ], tests ),
		attempt( [ '6.3', '6.4' ], delivery ),
		attempt( [ '7.1', '7.2', '7.4' ], dependencies ),
		attempt( [ '8.1', '8.2', '8.4' ], docs ),
		attempt( [ '9.1', '9.2', '9.3', '9.4' ], people ),
	] );
	if ( ! cleaning ) { // Stopping it breaks every measurement, so there would be nothing to report.
		fixFirst();
		report( commit, earlier );
	}
} finally {
	await cleanUp();
}
