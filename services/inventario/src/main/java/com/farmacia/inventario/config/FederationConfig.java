package com.farmacia.inventario.config;

import com.apollographql.federation.graphqljava.Federation;
import com.apollographql.federation.graphqljava._Entity;
import com.farmacia.inventario.domain.model.Producto;
import com.farmacia.inventario.domain.port.in.ConsultarStockUseCase;
import graphql.schema.DataFetcher;
import org.springframework.boot.autoconfigure.graphql.GraphQlSourceBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Convierte el esquema de Spring GraphQL en un subgrafo de Apollo Federation 2.
 *
 * Además de {@code _service { sdl }} (que Federation.transform añade solo),
 * implementa {@code _entities}: cuando otro subgrafo devuelve una referencia
 * {@code { __typename: "Producto", id }}, el gateway pide aquí el resto de
 * campos. Es lo que permite que Producto sea una entidad ({@code @key}).
 */
@Configuration
public class FederationConfig {

    private static final String PRODUCTO = "Producto";

    @Bean
    public GraphQlSourceBuilderCustomizer federationCustomizer(ConsultarStockUseCase consultarStock) {
        DataFetcher<List<Object>> entidades = env -> {
            List<Map<String, Object>> representaciones = env.getArgument(_Entity.argumentName);
            return representaciones.stream()
                    .map(rep -> resolverEntidad(rep, consultarStock))
                    .toList();
        };

        return builder -> builder.schemaFactory((registry, wiring) ->
                Federation.transform(registry, wiring)
                        .fetchEntities(entidades)
                        .resolveEntityType(env -> {
                            Object entidad = env.getObject();
                            if (entidad instanceof Producto) {
                                return env.getSchema().getObjectType(PRODUCTO);
                            }
                            return null;
                        })
                        .build());
    }

    private static Object resolverEntidad(Map<String, Object> representacion, ConsultarStockUseCase consultarStock) {
        if (!PRODUCTO.equals(representacion.get("__typename"))) {
            return null;
        }
        Object id = representacion.get("id");
        if (id == null) {
            return null;
        }
        try {
            return consultarStock.obtenerPorId(UUID.fromString(id.toString())).orElse(null);
        } catch (IllegalArgumentException idNoUuid) {
            return null;
        }
    }
}
