import { beforeEach, describe, test } from "node:test";
import assert from "node:assert/strict";
import { Proveedor } from "../src/domain/aggregates/Proveedor";
import { ProveedoresHandler, SolicitudInvalidaError } from "../src/application/commands/ProveedoresHandler";
import { RecibirOrdenCompraHandler } from "../src/application/commands/RecibirOrdenCompraHandler";
import { AprobarOrdenCompraHandler, OrdenNoAprobableError } from "../src/application/commands/AprobarOrdenCompraHandler";
import { crearBorradorReposicion } from "../src/application/orchestrator/SagaOrchestrator";
import { EstadoOrden } from "../src/domain/value-objects/EstadoOrden";
import { OrdenesEnMemoria, ProveedorFalso, ProveedoresEnMemoria, PublisherEspia } from "./fakes";

const AHORA = new Date("2026-11-10T12:00:00Z");

describe("Proveedor (agregado)", () => {
  test("se registra activo y deriva su id del nombre", () => {
    const p = Proveedor.registrar({ nombre: "Farmacéutica Oriente", nit: "123456789", diasEntrega: 3 });
    assert.equal(p.getId(), "PROV-FARMACEUTICA-ORIENTE");
    assert.equal(p.estaActivo(), true);
  });

  test("valida NIT, email y días de entrega", () => {
    assert.throws(() => Proveedor.registrar({ nombre: "X", nit: "12", diasEntrega: 1 }), /NIT/);
    assert.throws(() => Proveedor.registrar({ nombre: "X", nit: "123456", email: "no-es-email", diasEntrega: 1 }), /Email/);
    assert.throws(() => Proveedor.registrar({ nombre: "X", nit: "123456", diasEntrega: 200 }), /días/);
  });
});

describe("Proveedores y recepción de mercadería", () => {
  let ordenes: OrdenesEnMemoria;
  let proveedores: ProveedoresEnMemoria;
  let bus: PublisherEspia;
  let gestion: ProveedoresHandler;
  let recibir: RecibirOrdenCompraHandler;
  let aprobar: AprobarOrdenCompraHandler;
  const ORDEN = "ORD-V-venta-1";

  beforeEach(async () => {
    ordenes = new OrdenesEnMemoria();
    proveedores = new ProveedoresEnMemoria();
    bus = new PublisherEspia();
    gestion = new ProveedoresHandler(proveedores, ordenes);
    recibir = new RecibirOrdenCompraHandler(ordenes, bus, () => AHORA);
    aprobar = new AprobarOrdenCompraHandler(ordenes, new ProveedorFalso(), bus, proveedores);
    await gestion.registrar({ proveedorId: "PROV-DROGUERIA-CENTRAL", nombre: "Droguería Central", nit: "1023456019", diasEntrega: 2 });
    await gestion.registrar({ proveedorId: "PROV-ANDINA", nombre: "Distribuidora Andina", nit: "2098765012", diasEntrega: 4 });
    await ordenes.save(crearBorradorReposicion(ORDEN, [{ productoId: "p1", cantidadSugeridaReposicion: 30 }], AHORA, "venta-1"));
  });

  test("un borrador se reasigna a otro proveedor activo", async () => {
    const orden = await gestion.asignarAOrden(ORDEN, "PROV-ANDINA");
    assert.equal(orden.getProveedorId(), "PROV-ANDINA");
    assert.equal(orden.getProveedorNombre(), "Distribuidora Andina");
  });

  test("no se asigna un proveedor inactivo ni se aprueba una orden de un proveedor inactivo", async () => {
    await gestion.cambiarEstado("PROV-ANDINA", false);
    await assert.rejects(gestion.asignarAOrden(ORDEN, "PROV-ANDINA"), (e: unknown) => e instanceof SolicitudInvalidaError && /inactivo/.test((e as Error).message));

    await gestion.cambiarEstado("PROV-DROGUERIA-CENTRAL", false);
    await assert.rejects(aprobar.execute(ORDEN), OrdenNoAprobableError);
  });

  test("un NIT duplicado de id o datos inválidos se rechazan como solicitud inválida", async () => {
    await assert.rejects(gestion.registrar({ proveedorId: "PROV-ANDINA", nombre: "Otra", nit: "999999", diasEntrega: 1 }), /Ya existe/);
    await assert.rejects(gestion.actualizar("PROV-ANDINA", { nit: "1" }), SolicitudInvalidaError);
  });

  test("recepción: la orden aprobada pasa a ENTREGADA y se publica orden.recibida con los lotes", async () => {
    await aprobar.execute(ORDEN);
    const lotes = [{ productoId: "p1", numeroLote: "LT-REC-01", fechaVencimiento: "2027-11-10", cantidad: 30 }];
    const orden = await recibir.execute(ORDEN, lotes);

    assert.equal(orden.getEstado(), EstadoOrden.ENTREGADA);
    assert.equal(orden.getFechaRecepcion()?.toISOString(), AHORA.toISOString());
    const evento = bus.con("orden.recibida");
    assert.equal(evento.length, 1);
    assert.deepEqual(evento[0].payload.lotes, lotes);
    assert.equal(evento[0].payload.ventaOrigenId, "venta-1");
  });

  test("repetir la recepción no cambia la orden pero reenvía el evento (Inventario es idempotente por lote)", async () => {
    await aprobar.execute(ORDEN);
    const lotes = [{ productoId: "p1", numeroLote: "LT-REC-01", fechaVencimiento: "2027-11-10", cantidad: 30 }];
    await recibir.execute(ORDEN, lotes);
    await recibir.execute(ORDEN, lotes);
    assert.equal(bus.con("orden.recibida").length, 2);
    assert.equal((await ordenes.findById(ORDEN))?.getLotesRecibidos().length, 1);
  });

  test("reglas de la recepción: orden aprobada, producto pedido, lote no vencido y sin repetir", async () => {
    const lote = { productoId: "p1", numeroLote: "LT-1", fechaVencimiento: "2027-01-01", cantidad: 5 };
    await assert.rejects(recibir.execute(ORDEN, [lote]), /se requiere APROBADA/);

    await aprobar.execute(ORDEN);
    await assert.rejects(recibir.execute(ORDEN, [{ ...lote, productoId: "otro" }]), /no figura en la orden/);
    await assert.rejects(recibir.execute(ORDEN, [{ ...lote, fechaVencimiento: "2026-11-10" }]), /vencido/);
    await assert.rejects(recibir.execute(ORDEN, [{ ...lote, cantidad: 0 }]), /Cantidad inválida/);
    await assert.rejects(recibir.execute(ORDEN, [lote, { ...lote, numeroLote: "lt-1" }]), /repetido/);
    await assert.rejects(recibir.execute(ORDEN, []), /al menos un lote/);
    assert.equal(bus.con("orden.recibida").length, 0);
  });
});
