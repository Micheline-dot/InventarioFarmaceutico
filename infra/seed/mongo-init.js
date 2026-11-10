// Inicialización y datos semilla para Ventas (MongoDB)

db = db.getSiblingDB('farmacia_ventas');

db.createCollection('ventas');

// El outbox vive embebido en cada venta (campo `outbox`): así el cambio de
// estado y su evento se escriben en una sola operación atómica (ADR-002).
db.ventas.createIndex({ "id": 1 }, { unique: true });
db.ventas.createIndex({ "idempotency_key": 1 }, { unique: true });
db.ventas.createIndex({ "numero_ticket": 1 }, { unique: true });
db.ventas.createIndex({ "fecha_emision": -1 });
// El relay busca documentos con eventos sin publicar.
db.ventas.createIndex({ "outbox.publicado": 1 });

// Fechas relativas: el reporte semanal (CU-03) debe mostrar datos el día de la demo.
const DIA = 24 * 60 * 60 * 1000;
const haceDias = (n) => new Date(Date.now() - n * DIA);

db.ventas.insertMany([
  {
    "_id": ObjectId("6716584f1a2b3c4d5e6f7a81"),
    "id": "8d1f2a6e-6c1b-4b7e-9a51-3f0c2d4e5a01",
    "idempotency_key": "11111111-2222-3333-4444-555555555555",
    "numero_ticket": "TK-2026-00001",
    "fecha_emision": haceDias(3),
    "estado": "CONFIRMADA",
    "cliente": {
      "rut_dni": "15.982.341-K",
      "nombre": "Carolina Soto"
    },
    "items": [
      {
        "producto_id": "c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33",
        "descripcion": "Paracetamol 500mg",
        "cantidad": 2,
        "precio_unitario": 2.50,
        "subtotal": 5.00
      }
    ],
    "total": 5.00,
    "metodo_pago": "EFECTIVO",
    "outbox": []
  },
  {
    "_id": ObjectId("6716584f1a2b3c4d5e6f7a82"),
    "id": "8d1f2a6e-6c1b-4b7e-9a51-3f0c2d4e5a02",
    "idempotency_key": "22222222-3333-4444-5555-666666666666",
    "numero_ticket": "TK-2026-00002",
    "fecha_emision": haceDias(1),
    "estado": "CONFIRMADA",
    "cliente": {
      "rut_dni": "18.432.190-2",
      "nombre": "Juan Pérez"
    },
    "items": [
      {
        "producto_id": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
        "descripcion": "Amoxicilina 500mg",
        "cantidad": 1,
        "precio_unitario": 4.50,
        "subtotal": 4.50
      },
      {
        "producto_id": "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22",
        "descripcion": "Ibuprofeno 600mg",
        "cantidad": 1,
        "precio_unitario": 3.80,
        "subtotal": 3.80
      }
    ],
    "receta_medica": {
      "requerida": true,
      "medico_matricula": "MED-3341",
      "receta_url": "/uploads/recetas/receta-00002.jpg"
    },
    "total": 8.30,
    "metodo_pago": "TARJETA_DEBITO",
    "outbox": []
  }
]);

print("MongoDB farmacia_ventas inicializado con éxito.");
