#FROM php:8.3-cli-alpine

#RUN apk add --no-cache \
#    git \
#    unzip \
#    libzip-dev \
#    openssl-dev \
#    autoconf \
#    build-base

#RUN pecl install mongodb && docker-php-ext-enable mongodb
#RUN docker-php-ext-install bcmath sockets

#COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

#WORKDIR /var/www/html
#COPY composer.json ./
#RUN composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader || true

#COPY . .

#EXPOSE 8082
#CMD ["php", "-S", "0.0.0.0:8082", "-t", "public"]


FROM php:8.3-cli-alpine

RUN apk add --no-cache \
    $PHPIZE_DEPS \
    linux-headers \
    git \
    unzip \
    libzip-dev \
    openssl-dev

RUN docker-php-ext-install -j2 bcmath sockets

RUN pecl install mongodb-1.21.5 \
    && docker-php-ext-enable mongodb

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

WORKDIR /var/www/html

COPY composer.json ./

RUN composer install \
    --no-dev \
    --no-interaction \
    --prefer-dist \
    --optimize-autoloader

COPY . .

EXPOSE 8082

CMD ["php", "-S", "0.0.0.0:8082", "-t", "public"]
