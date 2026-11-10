FROM php:8.3-cli-alpine

RUN apk add --no-cache \
    $PHPIZE_DEPS \
    linux-headers \
    git \
    unzip \
    libzip-dev \
    openssl-dev

# sockets: php-amqplib · pcntl: apagado limpio del worker con SIGTERM
RUN docker-php-ext-install -j2 bcmath sockets pcntl

RUN pecl install mongodb-1.21.5 \
    && docker-php-ext-enable mongodb

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

WORKDIR /var/www/html

# composer.lock fija las versiones: la imagen es reproducible.
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-interaction --prefer-dist --no-scripts --no-autoloader

COPY . .
RUN composer dump-autoload --no-dev --optimize

EXPOSE 8082

# El mismo contenedor sirve dos procesos según el comando:
#   - por defecto: el subgrafo GraphQL (php -S)
#   - service-ventas-worker en docker-compose: php bin/worker.php
CMD ["php", "-S", "0.0.0.0:8082", "-t", "public"]
