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
 * Se declaran el exchange de eventos, el de dead-letter y únicamente las colas
 * que este servicio consume. Declararlo desde el código hace que el arranque no
 * dependa de que RabbitMQ haya cargado {@code definitions.json}; ambos deben
 * coincidir exactamente (mismos argumentos), o RabbitMQ rechaza la declaración
 * con PRECONDITION_FAILED.
 *
 * Inventario es participante de la saga, no orquestador: solo recibe comandos
 * de Compras ({@code saga.*}) y responde con eventos ({@code stock.*}).
 */
@Configuration
public class RabbitMQConfig {

    /** Exchange al que van los mensajes rechazados tras agotar reintentos. */
    public static final String DEAD_LETTER_EXCHANGE = "farmacia.dlx";
    public static final String DEAD_LETTER_QUEUE = "farmacia.dead-letter";

    @Value("${farmacia.rabbitmq.exchange:farmacia.events}")
    private String exchangeName;

    @Value("${farmacia.rabbitmq.queue.reservar:inventario.reservar-stock}")
    private String colaReservar;

    @Value("${farmacia.rabbitmq.queue.compensar:inventario.compensar}")
    private String colaCompensar;

    @Value("${farmacia.rabbitmq.queue.confirmar:inventario.confirmar-reserva}")
    private String colaConfirmar;

    @Value("${farmacia.rabbitmq.queue.recepcion:inventario.recepcion}")
    private String colaRecepcion;

    @Bean
    public TopicExchange farmaciaEventsExchange() {
        return new TopicExchange(exchangeName, true, false);
    }

    @Bean
    public TopicExchange deadLetterExchange() {
        return new TopicExchange(DEAD_LETTER_EXCHANGE, true, false);
    }

    @Bean
    public Queue colaDeadLetter() {
        return QueueBuilder.durable(DEAD_LETTER_QUEUE).build();
    }

    @Bean
    public Binding bindingDeadLetter(Queue colaDeadLetter, TopicExchange deadLetterExchange) {
        return BindingBuilder.bind(colaDeadLetter).to(deadLetterExchange).with("#");
    }

    @Bean
    public Queue colaReservarStock() {
        return colaConDeadLetter(colaReservar);
    }

    @Bean
    public Queue colaCompensarInventario() {
        return colaConDeadLetter(colaCompensar);
    }

    @Bean
    public Queue colaConfirmarReserva() {
        return colaConDeadLetter(colaConfirmar);
    }

    /** Paso 1 de la saga: el orquestador ordena reservar el stock de una venta. */
    @Bean
    public Binding bindingReservarStock(Queue colaReservarStock, TopicExchange farmaciaEventsExchange) {
        return BindingBuilder.bind(colaReservarStock).to(farmaciaEventsExchange).with("saga.reservar.stock");
    }

    /** Compensación: el orquestador ordena devolver el stock de una venta fallida. */
    @Bean
    public Binding bindingCompensacionSaga(Queue colaCompensarInventario, TopicExchange farmaciaEventsExchange) {
        return BindingBuilder.bind(colaCompensarInventario).to(farmaciaEventsExchange).with("saga.compensar.inventario");
    }

    /** Cierre: la saga terminó bien y las reservas pasan a definitivas. */
    @Bean
    public Binding bindingConfirmarReserva(Queue colaConfirmarReserva, TopicExchange farmaciaEventsExchange) {
        return BindingBuilder.bind(colaConfirmarReserva).to(farmaciaEventsExchange).with("saga.confirmar.venta");
    }

    @Bean
    public Queue colaRecepcionMercaderia() {
        return colaConDeadLetter(colaRecepcion);
    }

    /** Fuera de la saga: Compras recibió mercadería y los lotes deben ingresar al stock. */
    @Bean
    public Binding bindingRecepcion(Queue colaRecepcionMercaderia, TopicExchange farmaciaEventsExchange) {
        return BindingBuilder.bind(colaRecepcionMercaderia).to(farmaciaEventsExchange).with("orden.recibida");
    }

    private Queue colaConDeadLetter(String nombre) {
        return QueueBuilder.durable(nombre)
                .withArgument("x-dead-letter-exchange", DEAD_LETTER_EXCHANGE)
                .build();
    }
}
