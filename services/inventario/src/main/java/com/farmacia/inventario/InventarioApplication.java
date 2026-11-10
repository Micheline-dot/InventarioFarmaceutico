package com.farmacia.inventario;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

// @EnableScheduling activa el relay del Transactional Outbox (ADR-002),
// que es quien entrega al broker los eventos ya confirmados en PostgreSQL.
@EnableScheduling
@SpringBootApplication
public class InventarioApplication {
    public static void main(String[] args) {
        SpringApplication.run(InventarioApplication.class, args);
    }
}
