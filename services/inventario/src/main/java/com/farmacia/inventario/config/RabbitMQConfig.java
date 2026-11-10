package com.farmacia.inventario.config;

import org.springframework.amqp.core.Binding;
import org.springframework.amqp.core.BindingBuilder;
import org.springframework.amqp.core.Queue;
import org.springframework.amqp.core.QueueBuilder;
import org.springframework.amqp.core.TopicExchange;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Topología AMQP que Inventario declara por sí mismo.
 *
 * Se declaran aquí el exchange y únicamente las colas que este servicio
 * consume: las colas de Ventas y Compras pertenecen a esos servicios y cada
 * uno declara las suyas. Declararlo desde el código hace que el arranque no
 * dependa de que RabbitMQ haya cargado {@code definitions.json}.
 *
 * Las declaraciones son idempotentes: si la cola ya existe con los mismos
 * atributos, RabbitMQ no hace nada.
 */
@Configuration
public class RabbitMQConfig {

    @Value("${farmacia.rabbitmq.exchange:farmacia.events}")
    private String exchangeName;

    @Value("${farmacia.rabbitmq.queue.reservar:inventario.reservar-stock}")
    private String colaReservar;

    @Value("${farmacia.rabbitmq.queue.compensar:inventario.compensar}")
    private String colaCompensar;

    @Bean
    public TopicExchange farmaciaEventsExchange() {
        return new TopicExchange(exchangeName, true, false);
    }

    @Bean
    public Queue colaReservarStock() {
        return QueueBuilder.durable(colaReservar).build();
    }

    @Bean
    public Queue colaCompensarInventario() {
        return QueueBuilder.durable(colaCompensar).build();
    }

    /** Ventas anuncia una venta iniciada y aquí se reserva el stock (paso 1 de la saga). */
    @Bean
    public Binding bindingVentaIniciada(Queue colaReservarStock, TopicExchange farmaciaEventsExchange) {
        return BindingBuilder.bind(colaReservarStock)
                .to(farmaciaEventsExchange)
                .with("venta.iniciada");
    }

    /**
     * Compensaciones de la saga. El comodín cubre {@code saga.compensar.inventario}
     * y {@code saga.compensar.venta}, tal como define
     * {@code infra/seed/rabbitmq-definitions.json}.
     */
    @Bean
    public Binding bindingCompensacionSaga(Queue colaCompensarInventario, TopicExchange farmaciaEventsExchange) {
        return BindingBuilder.bind(colaCompensarInventario)
                .to(farmaciaEventsExchange)
                .with("saga.compensar.*");
    }
}
