package com.farmacia.inventario.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.time.Clock;

/**
 * El reloj se inyecta en lugar de llamar a {@code LocalDate.now()} directamente
 * para que las reglas que dependen de la fecha (lotes vencidos, FEFO) puedan
 * probarse con una fecha fija.
 */
@Configuration
public class TiempoConfig {

    @Bean
    public Clock clock() {
        return Clock.systemDefaultZone();
    }
}
