<?php
/**
 * Notes every permission check of the plugin and whether it ever turned a caller away.
 *
 * tests.mjs loads this before the test suite. At the end it leaves gates.json next to this file.
 */

$GLOBALS['rubric_gates'] = array();

/** Names a check by its function or method, or by the place in the code where a closure starts. */
function rubric_name( $check ): string {
	if ( is_string( $check ) ) {
		return $check;
	}
	if ( is_array( $check ) ) {
		return ( is_object( $check[0] ) ? get_class( $check[0] ) : $check[0] ) . '::' . $check[1];
	}
	$closure = new ReflectionFunction( $check );
	return preg_replace( '#^.*/plugins/desktop-mode/#', '', $closure->getFileName() ) . ':' . $closure->getStartLine();
}

function rubric_gate( $check ): Closure {
	$name                             = rubric_name( $check );
	$GLOBALS['rubric_gates'][ $name ] = $GLOBALS['rubric_gates'][ $name ] ?? false;
	return static function ( ...$args ) use ( $check, $name ) {
		$allowed = call_user_func_array( $check, $args );
		if ( ! $allowed || is_wp_error( $allowed ) ) {
			$GLOBALS['rubric_gates'][ $name ] = true;
		}
		return $allowed;
	};
}

function rubric_routes( $routes ) {
	// Tests that inspect the routes must see the real callbacks, so they are only wrapped while a request is served.
	$serving = in_array( 'match_request_to_handler', array_column( debug_backtrace( DEBUG_BACKTRACE_IGNORE_ARGS ), 'function' ), true );
	foreach ( $routes as $path => $handlers ) {
		if ( 0 !== strpos( $path, '/desktop-mode/' ) ) {
			continue;
		}
		foreach ( $handlers as $index => $handler ) {
			$check = $handler['permission_callback'] ?? '__return_true';
			if ( ! is_int( $index ) || '__return_true' === $check ) {
				continue;
			}
			$gate = rubric_gate( $check );
			if ( $serving ) {
				$routes[ $path ][ $index ]['permission_callback'] = $gate;
			}
		}
	}
	return $routes;
}

function rubric_ability( $args, $id ) {
	if ( 0 === strpos( $id, 'desktop-mode/' ) && ! empty( $args['permission_callback'] ) ) {
		$args['permission_callback'] = rubric_gate( $args['permission_callback'] );
	}
	return $args;
}

// WordPress is not loaded yet, so the filters go where it looks for early ones.
$GLOBALS['wp_filter']['rest_endpoints'][9999][]           = array(
	'function'      => 'rubric_routes',
	'accepted_args' => 1,
);
$GLOBALS['wp_filter']['wp_register_ability_args'][9999][] = array(
	'function'      => 'rubric_ability',
	'accepted_args' => 2,
);

register_shutdown_function(
	static function () {
		file_put_contents( __DIR__ . '/gates.json', json_encode( $GLOBALS['rubric_gates'], JSON_FORCE_OBJECT ) );
	}
);
