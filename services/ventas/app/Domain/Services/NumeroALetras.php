<?php

namespace App\Domain\Services;

/**
 * Convierte un importe al literal que exige un comprobante boliviano:
 * 125.50 → "CIENTO VEINTICINCO 50/100 BOLIVIANOS".
 *
 * Servicio de dominio puro (sin dependencias): admite de 0 a 999 999 999,99.
 */
final class NumeroALetras
{
    private const UNIDADES = ['', 'UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE'];
    private const DIEZ_A_VEINTINUEVE = [
        10 => 'DIEZ', 11 => 'ONCE', 12 => 'DOCE', 13 => 'TRECE', 14 => 'CATORCE', 15 => 'QUINCE',
        16 => 'DIECISÉIS', 17 => 'DIECISIETE', 18 => 'DIECIOCHO', 19 => 'DIECINUEVE', 20 => 'VEINTE',
        21 => 'VEINTIUNO', 22 => 'VEINTIDÓS', 23 => 'VEINTITRÉS', 24 => 'VEINTICUATRO', 25 => 'VEINTICINCO',
        26 => 'VEINTISÉIS', 27 => 'VEINTISIETE', 28 => 'VEINTIOCHO', 29 => 'VEINTINUEVE',
    ];
    private const DECENAS = [3 => 'TREINTA', 4 => 'CUARENTA', 5 => 'CINCUENTA', 6 => 'SESENTA',
        7 => 'SETENTA', 8 => 'OCHENTA', 9 => 'NOVENTA'];
    private const CENTENAS = [1 => 'CIENTO', 2 => 'DOSCIENTOS', 3 => 'TRESCIENTOS', 4 => 'CUATROCIENTOS',
        5 => 'QUINIENTOS', 6 => 'SEISCIENTOS', 7 => 'SETECIENTOS', 8 => 'OCHOCIENTOS', 9 => 'NOVECIENTOS'];

    public static function importe(float $monto, string $moneda = 'BOLIVIANOS'): string
    {
        if ($monto < 0 || $monto >= 1_000_000_000) {
            throw new \InvalidArgumentException("Importe fuera de rango para el literal: {$monto}");
        }
        $centavosTotales = (int) round($monto * 100);
        $entero = intdiv($centavosTotales, 100);
        $centavos = $centavosTotales % 100;
        return sprintf('%s %02d/100 %s', self::entero($entero), $centavos, $moneda);
    }

    public static function entero(int $n): string
    {
        if ($n === 0) return 'CERO';

        $partes = [];
        $millones = intdiv($n, 1_000_000);
        $miles = intdiv($n % 1_000_000, 1000);
        $resto = $n % 1000;

        if ($millones > 0) {
            $partes[] = $millones === 1 ? 'UN MILLÓN' : self::apocope(self::hasta999($millones)) . ' MILLONES';
        }
        if ($miles > 0) {
            $partes[] = $miles === 1 ? 'MIL' : self::apocope(self::hasta999($miles)) . ' MIL';
        }
        if ($resto > 0) {
            $partes[] = self::hasta999($resto);
        }
        return implode(' ', $partes);
    }

    private static function hasta999(int $n): string
    {
        if ($n === 100) return 'CIEN';
        $centena = intdiv($n, 100);
        $decena = $n % 100;
        $texto = $centena > 0 ? self::CENTENAS[$centena] : '';
        $resto = self::hasta99($decena);
        return trim($texto . ($texto !== '' && $resto !== '' ? ' ' : '') . $resto);
    }

    private static function hasta99(int $n): string
    {
        if ($n < 10) return self::UNIDADES[$n];
        if ($n < 30) return self::DIEZ_A_VEINTINUEVE[$n];
        $unidad = $n % 10;
        return self::DECENAS[intdiv($n, 10)] . ($unidad > 0 ? ' Y ' . self::UNIDADES[$unidad] : '');
    }

    /** "VEINTIUNO MIL" → "VEINTIÚN MIL", "UNO MILLONES" no ocurre (se trata aparte). */
    private static function apocope(string $texto): string
    {
        if (str_ends_with($texto, 'VEINTIUNO')) return substr($texto, 0, -strlen('VEINTIUNO')) . 'VEINTIÚN';
        if (str_ends_with($texto, 'UNO')) return substr($texto, 0, -3) . 'UN';
        return $texto;
    }
}
