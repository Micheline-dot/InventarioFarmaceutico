-- Inicialización de Esquema y Datos Semilla para Inventario (PostgreSQL)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DROP TABLE IF EXISTS outbox_events CASCADE;
DROP TABLE IF EXISTS reservas CASCADE;
DROP TABLE IF EXISTS lotes CASCADE;
DROP TABLE IF EXISTS productos CASCADE;

CREATE TABLE productos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo_barras VARCHAR(50) UNIQUE NOT NULL,
    nombre_comercial VARCHAR(150) NOT NULL,
    principio_activo VARCHAR(150) NOT NULL,
    concentracion VARCHAR(50) NOT NULL,
    stock_total INT NOT NULL DEFAULT 0,
    stock_minimo INT NOT NULL DEFAULT 10,
    requiere_receta BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE lotes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    producto_id UUID NOT NULL REFERENCES productos(id) ON DELETE CASCADE,
    numero_lote VARCHAR(50) NOT NULL,
    fecha_vencimiento DATE NOT NULL,
    stock_disponible INT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT chk_stock_positivo CHECK (stock_disponible >= 0)
);

CREATE TABLE reservas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    venta_id UUID NOT NULL,
    producto_id UUID NOT NULL REFERENCES productos(id),
    lote_id UUID NOT NULL REFERENCES lotes(id),
    cantidad INT NOT NULL,
    estado VARCHAR(30) NOT NULL DEFAULT 'PENDIENTE',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE outbox_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    aggregate_type VARCHAR(50) NOT NULL,
    aggregate_id VARCHAR(100) NOT NULL,
    event_type VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    publicado BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Inserción de Datos Semilla
INSERT INTO productos (id, codigo_barras, nombre_comercial, principio_activo, concentracion, stock_total, stock_minimo, requiere_receta) VALUES
('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', '7800012345678', 'Amoxicilina 500mg', 'Amoxicilina', '500 mg', 35, 10, TRUE),
('b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22', '7800012345679', 'Ibuprofeno 600mg', 'Ibuprofeno', '600 mg', 50, 15, FALSE),
('c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33', '7800012345680', 'Paracetamol 500mg', 'Paracetamol', '500 mg', 80, 20, FALSE),
('d3eebc99-9c0b-4ef8-bb6d-6bb9bd380a44', '7800012345681', 'Losartán 50mg', 'Losartán Potásico', '50 mg', 25, 10, TRUE),
('e4eebc99-9c0b-4ef8-bb6d-6bb9bd380a55', '7800012345682', 'Omeprazol 20mg', 'Omeprazol', '20 mg', 8, 12, FALSE); -- Stock bajo el mínimo intencional para alertas

-- Lotes asociados
--
-- Las fechas son relativas a CURRENT_DATE para que la demostración no caduque:
-- con fechas absolutas, el lote "próximo a vencer" deja de estarlo en una
-- semana y las alertas de n8n y la política FEFO dejan de poder mostrarse.
--
-- Escenarios que cubre el seed:
--   Amoxicilina: dos lotes, el primero vence en 5 días → FEFO lo despacha primero
--                y aparece en lotesPorVencer(dias: 30).
--   Omeprazol:   su único lote ya venció → 8 unidades en stock_total pero 0
--                vendibles; además está bajo el mínimo (8 <= 12).
--   Losartán:    antes declaraba stock_total = 25 sin ningún lote que lo
--                respaldara; ahora tiene su lote.
INSERT INTO lotes (id, producto_id, numero_lote, fecha_vencimiento, stock_disponible) VALUES
('f5eebc99-9c0b-4ef8-bb6d-6bb9bd380a66', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'LT-AMX-2026-01', CURRENT_DATE + INTERVAL '220 days', 20),
('a6eebc99-9c0b-4ef8-bb6d-6bb9bd380a77', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'LT-AMX-2025-09', CURRENT_DATE + INTERVAL '5 days', 15),   -- Próximo a vencer
('b7eebc99-9c0b-4ef8-bb6d-6bb9bd380a88', 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22', 'LT-IBU-2026-03', CURRENT_DATE + INTERVAL '400 days', 50),
('c8eebc99-9c0b-4ef8-bb6d-6bb9bd380a99', 'c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33', 'LT-PAR-2026-05', CURRENT_DATE + INTERVAL '430 days', 80),
('e1eebc99-9c0b-4ef8-bb6d-6bb9bd380b22', 'd3eebc99-9c0b-4ef8-bb6d-6bb9bd380a44', 'LT-LOS-2026-04', CURRENT_DATE + INTERVAL '300 days', 25),
('d9eebc99-9c0b-4ef8-bb6d-6bb9bd380b11', 'e4eebc99-9c0b-4ef8-bb6d-6bb9bd380a55', 'LT-OME-2026-02', CURRENT_DATE - INTERVAL '9 days', 8);   -- Vencido y bajo stock
