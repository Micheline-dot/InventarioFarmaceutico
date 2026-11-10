package com.farmacia.inventario.domain.port.out;

import java.util.Map;

/**
 * Puerto de salida para la emisión de eventos de dominio hacia el bus.
 *
 * El dominio declara únicamente la intención de publicar. Quién garantiza la
 * entrega —y cómo— es decisión del adaptador: la implementación vigente escribe
 * en la tabla outbox dentro de la misma transacción de negocio (ADR-002), de modo
 * que un rollback descarta el evento junto con el cambio de datos.
 */
public interface EventPublisherPort {

    /**
     * @param routingKey clave de enrutamiento topic del evento (ej. "stock.reservado")
     * @param payload    cuerpo del evento, serializable a JSON
     */
    void publish(String routingKey, Map<String, Object> payload);
}
