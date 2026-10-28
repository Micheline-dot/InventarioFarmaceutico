// Inicialización y datos semilla para Ventas (MongoDB)

db = db.getSiblingDB('farmacia_ventas');

db.createCollection('ventas');
db.createCollection('outbox');

db.ventas.createIndex({ "idempotency_key": 1 }, { unique: true });
db.ventas.createIndex({ "numero_ticket": 1 }, { unique: true });
db.ventas.createIndex({ "fecha_emision": -1 });

db.ventas.insertMany([
  {
    "_id": ObjectId("6716584f1a2b3c4d5e6f7a81"),
    "idempotency_key": "11111111-2222-3333-4444-555555555555",
    "numero_ticket": "TK-2026-00001",
    "fecha_emision": new Date("2026-10-18T10:15:00Z"),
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
    "created_at": new Date("2026-10-18T10:15:00Z")
  },
  {
    "_id": ObjectId("6716584f1a2b3c4d5e6f7a82"),
    "idempotency_key": "22222222-3333-4444-5555-666666666666",
    "numero_ticket": "TK-2026-00002",
    "fecha_emision": new Date("2026-10-19T14:40:00Z"),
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
    "created_at": new Date("2026-10-19T14:40:00Z")
  }
]);

print("MongoDB farmacia_ventas inicializado con éxito.");
