/** Areas 6, 7 and 9: CI, dependencies, pull requests and authors. */
import path from 'node:path';
import { record } from './results.mjs';
import { captures, gh, git, GITHUB, monthsBefore, read, rows, run, save, source, unique } from './workspace.mjs';

/* ---------- 6. Build and delivery ---------- */

export async function delivery() {
	const runs = ( event, ...more ) => gh( 'run', 'list', '-R', GITHUB, '--workflow', 'ci.yml', '--event', event, ...more,
		'--limit', '100', '--json', 'conclusion,attempt,startedAt,updatedAt,url' );
	const [ trunk, pulls, rules ] = await Promise.all( [
		runs( 'push', '--branch', 'trunk' ),
		runs( 'pull_request' ),
		gh( 'api', `repos/${ GITHUB }/rules/branches/trunk` ),
	] );

	const finished = trunk.filter( ( one ) => /^(success|failure)$/.test( one.conclusion ) );
	record( '6.3', { '': {
		total: finished.length,
		failing: finished.filter( ( one ) => one.conclusion === 'failure' || one.attempt > 1 ).map( ( one ) => one.url ),
	} } );

	const minutes = ( one ) => Math.round( ( new Date( one.updatedAt ) - new Date( one.startedAt ) ) / 60000 );
	const passed = pulls.filter( ( one ) => one.conclusion === 'success' && one.attempt === 1 );
	record( '6.4', { '': {
		total: passed.length,
		failing: passed.filter( ( one ) => minutes( one ) > 15 ).map( ( one ) => `${ one.url } ${ minutes( one ) } minutes` ),
	} } );

	const guides = [ ...source.rules, 'docs/DEVELOPMENT.md' ].map( read ).join( '\n' );
	const checks = unique( captures( guides, /npm run ((?:lint|test|typecheck|build|check)[a-z0-9:]*)/g ) )
		.filter( ( name ) => ! /:(fix|watch|install)$|^build:/.test( name ) ).sort();
	const required = rules.filter( ( rule ) => rule.type === 'required_status_checks' )
		.flatMap( ( rule ) => rule.parameters.required_status_checks.map( ( one ) => one.context ) );
	save( 'by-hand/6.1.txt', [ 'Checks the guides name:', ...checks.map( ( name ) => `  npm run ${ name }` ),
		'Jobs GitHub requires before a merge:', ...required.map( ( name ) => `  ${ name }` ) ] );
	save( 'by-hand/6.2.txt', read( 'docs/DEVELOPMENT.md' ).match( /## Dev loop[\s\S]*?```bash\n([\s\S]*?)```/ )[ 1 ] );
}

/* ---------- 7. Dependencies ---------- */

/** The packages that a package.json or a composer.json asks for directly. */
function directPackages( file ) {
	const manifest = JSON.parse( read( file ) );
	return { ...manifest.dependencies, ...manifest.devDependencies, ...manifest.require, ...manifest[ 'require-dev' ] };
}

export async function dependencies() {
	const npm = directPackages( 'package.json' );
	const composer = directPackages( 'composer.json' );
	const total = Object.keys( npm ).length + Object.keys( composer ).length;
	const [ npmOutdated, composerOutdated, npmAudit, composerAudit ] = ( await Promise.all( [
		run( 'npm', [ 'outdated', '--json' ], { ok: [ 0, 1 ] } ),
		run( 'composer', [ 'outdated', '--direct', '--format=json' ], { ok: [ 0, 1 ] } ),
		run( 'npm', [ 'audit', '--json' ], { ok: [ 0, 1 ] } ),
		run( 'composer', [ 'audit', '--format=json' ], { ok: [ 0, 1, 2, 3 ] } ),
	] ) ).map( JSON.parse );

	const major = ( version ) => parseInt( version.replace( /^v/, '' ), 10 );
	const versions = [
		...Object.entries( npmOutdated ).filter( ( [ name ] ) => npm[ name ] ).map( ( [ name, one ] ) => [ name, one.current, one.latest ] ),
		...composerOutdated.installed.map( ( one ) => [ one.name, one.version, one.latest ] ),
	];
	record( '7.1', { '': {
		total,
		failing: versions.filter( ( [ , current, latest ] ) => major( latest ) - major( current ) >= 2 )
			.map( ( [ name, current, latest ] ) => `${ name } ${ current }, latest ${ latest }` ),
	} } );

	const isBad = ( one ) => /^(high|critical)$/.test( one.severity );
	record( '7.2', { '': { total, failing: [
		...Object.values( npmAudit.vulnerabilities ).filter( ( one ) => one.isDirect && isBad( one ) ).map( ( one ) => one.name ),
		...Object.keys( composerAudit.advisories ).filter( ( name ) => composer[ name ] && Object.values( composerAudit.advisories[ name ] ).some( isBad ) ),
	] } } );

	unwatchedManifests();
	listDownloads();
}

/** Compares the files that declare dependencies with the folders that Dependabot watches. */
function unwatchedManifests() {
	const watched = read( '.github/dependabot.yml' ).split( 'package-ecosystem:' ).slice( 1 ).flatMap( ( block ) => {
		const [ ecosystem ] = block.match( /[\w-]+/ );
		return captures( block, /^\s*(?:directory:|-)\s*["']?(\/[^"'\s]*)/gm ).map( ( folder ) => `${ ecosystem } ${ folder }` );
	} );
	const ecosystems = { 'package.json': 'npm', 'composer.json': 'composer', 'requirements.txt': 'pip' };
	const manifests = source.tracked
		.filter( ( file ) => ecosystems[ path.basename( file ) ] && ! file.startsWith( 'extensions/' ) )
		.filter( ( file ) => ! file.endsWith( '.json' ) || Object.keys( directPackages( file ) ).length )
		.map( ( file ) => ( { file, key: `${ ecosystems[ path.basename( file ) ] } ${ path.posix.join( '/', path.dirname( file ) ) }` } ) );
	manifests.push( { file: '.github/workflows', key: 'github-actions /' } );
	record( '7.4', { '': { total: manifests.length, failing: manifests.filter( ( one ) => ! watched.includes( one.key ) ).map( ( one ) => one.file ) } } );
}

function listDownloads() {
	const fetches = /uses:|\bnpm (--prefix \S+ )?(ci|install|i)\b|composer install|test:php:install|plugin install|curl |wget |pip (download|install)|uvx |image:|-version: |"core":/;
	const locked = Object.values( JSON.parse( read( 'package-lock.json' ) ).packages ).flatMap( ( one ) => Object.keys( one.bin ?? {} ) );
	const isDownload = ( line ) => ! line.startsWith( '#' ) &&
		( fetches.test( line ) || captures( line, /\bnpx ([\w-]+)/g ).some( ( name ) => ! locked.includes( name ) ) );
	const places = new Map();
	for ( const file of source.tracked.filter( ( one ) => one.startsWith( '.github/workflows/' ) ) ) {
		for ( const line of read( file ).split( '\n' ).map( ( one ) => one.trim() ).filter( isDownload ) ) {
			const download = line.replace( /^- /, '' ).replace( /^run: /, '' );
			places.set( download, unique( [ ...( places.get( download ) ?? [] ), path.basename( file ) ] ) );
		}
	}
	const { core } = JSON.parse( read( '.wp-env.tests.json' ) );
	save( 'by-hand/7.3.txt', [ ...[ ...places ].sort().map( ( [ download, files ] ) => `${ download }   (${ files.join( ', ' ) })` ),
		`"core": ${ core }   (.wp-env.tests.json)`, 'The container images that wp-env starts' ] );
}

/* ---------- 9. Changes and people ---------- */

export async function people() {
	const merged = ( fields ) => gh( 'pr', 'list', '-R', GITHUB, '--state', 'merged', '--limit', '100', '--json', `number,title,${ fields }` );
	const [ pulls, texts ] = await Promise.all( [ merged( 'author,additions,files,reviews' ), merged( 'body,closingIssuesReferences' ) ] );
	const recordPulls = ( id, list, fails, detail = () => '' ) => record( id, { '': {
		total: list.length,
		failing: list.filter( fails ).map( ( pull ) => `#${ pull.number } ${ pull.title }${ detail( pull ) }` ),
	} } );

	const generated = /(^|\/)(package-lock\.json|composer\.lock|skills-lock\.json)$|^(languages|assets\/vendor)\/|^extensions\/[^/]+\/(assets\/js|dist)\/|\.(svg|png|jpg|po|pot|mo)$/;
	const added = ( pull ) => pull.files.filter( ( file ) => generated.test( file.path ) )
		.reduce( ( lines, file ) => lines - file.additions, pull.additions );
	recordPulls( '9.1', pulls, ( pull ) => added( pull ) > 1000, ( pull ) => `, ${ added( pull ) } lines added` );
	recordPulls( '9.2', pulls, ( pull ) => ! pull.reviews.some( ( one ) => one.state === 'APPROVED' && one.author.login !== pull.author.login ) );

	const words = ( text ) => text.replace( /<!--[\s\S]*?-->/g, '' ).split( /\s+/ ).filter( Boolean ).length;
	recordPulls( '9.3', texts, ( pull ) => ! pull.closingIssuesReferences.length && words( pull.body ) < 50 );
	await onePersonFolders();
}

async function onePersonFolders() {
	const log = await git( 'log', `--since=${ await monthsBefore( 12 ) }`, '--no-merges', '--format=@%aN', '--name-only', '--', 'src', 'includes', 'apps' );
	const authors = new Map(); // folder → the author of each commit that touched it
	for ( const commit of log.split( /^@/m ).slice( 1 ) ) {
		const [ name, ...files ] = rows( commit );
		const touched = files.map( ( file ) => file.split( '/' ) ).filter( ( parts ) => parts.length > 2 ).map( ( parts ) => `${ parts[ 0 ] }/${ parts[ 1 ] }` );
		unique( touched ).forEach( ( folder ) => authors.set( folder, [ ...( authors.get( folder ) ?? [] ), name ] ) );
	}
	const busy = [ ...authors ].filter( ( [ , names ] ) => names.length >= 5 ).map( ( [ folder, names ] ) => ( {
		folder,
		commits: names.length,
		most: Math.max( ...unique( names ).map( ( name ) => names.filter( ( one ) => one === name ).length ) ),
	} ) );
	record( '9.4', { '': {
		total: busy.length,
		failing: busy.filter( ( one ) => one.most / one.commits > 0.8 ).map( ( one ) => `${ one.folder }: ${ one.most } of ${ one.commits } commits by one person` ),
	} } );
}
