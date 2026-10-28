
package com.farmacia.inventario.config;

import com.apollographql.federation.graphqljava.Federation;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.boot.autoconfigure.graphql.GraphQlSourceBuilderCustomizer;

@Configuration
public class FederationConfig {

    @Bean
    public GraphQlSourceBuilderCustomizer federationCustomizer() {
        return builder -> builder.schemaFactory(
                (typeDefinitionRegistry, runtimeWiring) -> Federation.transform(typeDefinitionRegistry, runtimeWiring)
                        .build());
    }
}
