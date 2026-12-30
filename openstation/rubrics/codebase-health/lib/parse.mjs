/** Reads the facts that several criteria need out of TypeScript, JavaScript and PHP files. */
import { createRequire } from 'node:module';
import path from 'node:path';
import { captures, folders, lineAt, read } from './workspace.mjs';

const parsed = new Map();
let ts;

/** Says whether a script keeps hidden state, how much it exports, whether it dodges the type checker, and what it catches. */
export function parseScript( file ) {
	if ( ! parsed.has( file ) ) {
		ts ??= createRequire( path.join( folders.clone, 'package.json' ) )( 'typescript' );
		const text = read( file );
		const tree = ts.createSourceFile( file, text, ts.ScriptTarget.Latest, true );
		parsed.set( file, {
			hasState: tree.statements.some( keepsState ),
			exports: tree.statements.reduce( ( sum, statement ) => sum + countExports( statement ), 0 ),
			...inspect( tree, text ),
		} );
	}
	return parsed.get( file );
}

/** A top-level `let`, or a top-level constant that starts as an empty Map, Set, array or object. */
function keepsState( statement ) {
	if ( ! ts.isVariableStatement( statement ) ) {
		return false;
	}
	const { flags, declarations } = statement.declarationList;
	return Boolean( flags & ts.NodeFlags.Let ) || declarations.some( ( { initializer: value } ) => value && (
		( ts.isNewExpression( value ) && /^(Weak)?(Map|Set)$/.test( value.expression.getText() ) && ! value.arguments?.length ) ||
		( ts.isArrayLiteralExpression( value ) && ! value.elements.length ) ||
		( ts.isObjectLiteralExpression( value ) && ! value.properties.length ) ) );
}

function countExports( statement ) {
	if ( ts.isExportDeclaration( statement ) ) {
		return statement.exportClause?.elements?.length ?? 0;
	}
	if ( ! statement.modifiers?.some( ( modifier ) => modifier.kind === ts.SyntaxKind.ExportKeyword ) ) {
		return 0;
	}
	return statement.declarationList?.declarations.length ?? 1;
}

function inspect( tree, text ) {
	const catches = [];
	let isUntyped = /@ts-(ignore|nocheck|expect-error)/.test( text );
	// Nothing in the body, and no comment inside it or on the same line.
	const isSilent = ( body ) => Boolean( body ) &&
		( ts.isBlock( body ) ? ! body.statements.length : /^(undefined|void 0)$/.test( body.getText() ) ) &&
		! /\/[/*]/.test( text.slice( body.getStart(), text.indexOf( '\n', body.end ) ) );

	const visit = ( node ) => {
		const isDoubleCast = ts.isAsExpression( node ) && ts.isAsExpression( node.expression ) &&
			node.expression.type.kind === ts.SyntaxKind.UnknownKeyword;
		if ( isDoubleCast || node.kind === ts.SyntaxKind.AnyKeyword ) {
			isUntyped = true;
		} else if ( ts.isCatchClause( node ) ) {
			catches.push( { line: lineAt( text, node.getStart() ), silent: isSilent( node.block ) } );
		} else if ( ts.isCallExpression( node ) && node.expression.name?.text === 'catch' ) {
			catches.push( { line: lineAt( text, node.expression.name.getStart() ), silent: isSilent( node.arguments[ 0 ]?.body ) } );
		}
		ts.forEachChild( node, visit );
	};
	visit( tree );
	return { catches, isUntyped };
}

/** Finds the catch blocks of a PHP file, those of its inline JavaScript included. */
export function phpCatches( file ) {
	const text = read( file );
	const block = /(?<![.\w])catch\s*(?:\([^)]*\)\s*)?\{(\s*\}(?!.*\/[/*]))?/g;
	const handler = /\.catch\(\s*(?:function\s*\(\s*\w*\s*\)\s*\{(\s*\}))?/g;
	return [ block, handler ].flatMap( ( pattern ) => [ ...text.matchAll( pattern ) ] )
		.map( ( match ) => ( { line: lineAt( text, match.index ), silent: Boolean( match[ 1 ] ) } ) );
}

/**
 * Lists the named functions of a PHP file and whether every parameter and the return value have a type.
 * With `docblocks`, a type that only the docblock right above the function gives counts too, and so do the inherited ones.
 */
export function phpSignatures( file, docblocks ) {
	const text = read( file );
	const start = /^[ \t]*(?:(?:public|private|protected|static|final|abstract)\s+)*function\s+&?(\w+)\s*\(/gm;
	return [ ...text.matchAll( start ) ].map( ( match ) => {
		const { parameters, end } = splitParameters( text, match.index + match[ 0 ].length );
		const docs = docblocks ? text.slice( 0, match.index ).match( /\/\*\*((?:(?!\*\/)[^])*)\*\/\s*(?:#\[.*\]\s*)*$/ )?.[ 1 ] ?? '' : '';
		const documented = captures( docs, /@param\s+[^\s$][^$]*\$(\w+)/g );
		const untyped = parameters.map( ( one ) => one.match( /^&?(?:\.{3})?\$(\w+)/ )?.[ 1 ] ).filter( Boolean );
		const hasReturnType = /^\s*:/.test( text.slice( end, end + 50 ) ) || /^__(con|de)struct$/.test( match[ 1 ] ) || /@return\s+[^\s*]/.test( docs );
		return {
			file,
			name: match[ 1 ],
			line: lineAt( text, match.index + match[ 0 ].indexOf( 'function' ) ),
			isTyped: /@inheritDoc/i.test( docs ) || ( hasReturnType && untyped.every( ( name ) => documented.includes( name ) ) ),
		};
	} );
}

/** Splits the parameter list that starts at `start`, right after its opening bracket. */
function splitParameters( text, start ) {
	const parameters = [];
	const noise = /\/\*[\s\S]*?\*\/|\/\/.*|\b(public|private|protected|readonly)\b/g;
	let from = start;
	let index = start;
	for ( let depth = 1; depth && index < text.length; index++ ) {
		const character = text[ index ];
		if ( character === "'" || character === '"' ) {
			index = text.indexOf( character, index + 1 );
		}
		depth += '(['.includes( character ) - ')]'.includes( character );
		if ( ! depth || ( character === ',' && depth === 1 ) ) {
			parameters.push( text.slice( from, index ).replace( noise, '' ).trim() );
			from = index + 1;
		}
	}
	return { parameters, end: index };
}
