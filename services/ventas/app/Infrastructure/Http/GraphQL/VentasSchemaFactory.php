<?php

namespace App\Infrastructure\Http\GraphQL;

use GraphQL\Type\Schema;
use GraphQL\Utils\BuildSchema;

/**
 * Construye el esquema GraphQL ejecutable del subgrafo de Ventas.
 *
 * Distingue dos SDL:
 *
 *  - El SDL *publicado* (el archivo schema/ventas.graphql tal cual) es lo que
 *    devuelve `_service { sdl }`. Apollo Router / rover lo leen para componer el
 *    supergrafo, y por eso conserva `extend schema @link(...)`.
 *
 *  - El SDL *ejecutable* es el mismo texto sin el bloque `extend schema` —que
 *    graphql-php no necesita— más el tipo `_Service` exigido por la
 *    especificación de Federation y la declaración de `@key`, que el SDL usa
 *    para marcar Producto como referencia a una entidad de Inventario. Sin `_service`, la composición falla con
 *    "subgraph does not support federation".
 */
class VentasSchemaFactory
{
    private const SDL_PATH = __DIR__ . '/schema/ventas.graphql';

    private static ?Schema $schema = null;
    private static ?string $sdl = null;

    /** SDL publicado, servido verbatim por _service { sdl }. */
    public static function sdlPublicado(): string
    {
        if (self::$sdl === null) {
            $contenido = @file_get_contents(self::SDL_PATH);
            if ($contenido === false) {
                throw new \RuntimeException('No se pudo leer el SDL del subgrafo en ' . self::SDL_PATH);
            }
            self::$sdl = $contenido;
        }
        return self::$sdl;
    }

    /** Esquema ejecutable, memorizado porque construirlo parsea el SDL completo. */
    public static function schema(): Schema
    {
        if (self::$schema === null) {
            self::$schema = BuildSchema::build(self::sdlEjecutable());
        }
        return self::$schema;
    }

    private static function sdlEjecutable(): string
    {
        // Se elimina el bloque 'extend schema @link(...)': las directivas de
        // Federation son metadatos de composición, no tipos que este servidor
        // deba resolver en runtime.
        $sinLink = preg_replace(
            '/extend\s+schema\s*@link\s*\([^)]*\)\s*/s',
            '',
            self::sdlPublicado()
        );

        $federacion = <<<'GRAPHQL'

        directive @key(fields: String!, resolvable: Boolean = true) repeatable on OBJECT | INTERFACE

        type _Service {
          sdl: String
        }

        extend type Query {
          _service: _Service!
        }
        GRAPHQL;

        return $sinLink . $federacion;
    }
}
