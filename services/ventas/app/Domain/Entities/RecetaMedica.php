<?php

namespace App\Domain\Entities;

class RecetaMedica
{
    public function __construct(
        private readonly bool $requerida,
        private readonly ?string $medicoMatricula = null,
        private readonly ?string $recetaUrl = null
    ) {}

    public function isRequerida(): bool { return $this->requerida; }
    public function getMedicoMatricula(): ?string { return $this->medicoMatricula; }
    public function getRecetaUrl(): ?string { return $this->recetaUrl; }
}
