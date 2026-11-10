import { readFileSync } from "fs";
import { join } from "path";
import { ApolloServer } from "@apollo/server";
import { buildSubgraphSchema } from "@apollo/subgraph";
import gql from "graphql-tag";
import { GraphQLError } from "graphql";
import { CrearOrdenCompraHandler } from "../../application/commands/CrearOrdenCompraCommand";
import { AprobarOrdenCompraHandler, OrdenNoAprobableError } from "../../application/commands/AprobarOrdenCompraHandler";
import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
import { Proveedor } from "../../domain/aggregates/Proveedor";
import { ProveedoresHandler, SolicitudInvalidaError } from "../../application/commands/ProveedoresHandler";
import { RecibirOrdenCompraHandler } from "../../application/commands/RecibirOrdenCompraHandler";
import { IProveedorRepository } from "../../domain/repositories/IProveedorRepository";
import { SagaVenta } from "../../domain/aggregates/SagaVenta";
import { IIdempotenciaRepository } from "../../domain/repositories/IIdempotenciaRepository";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { ISagaVentaRepository } from "../../domain/repositories/ISagaVentaRepository";
import { ClaveIdempotencia } from "../../domain/value-objects/ClaveIdempotencia";
import { InstantaneaCircuito } from "../resiliencia/CircuitBreaker";

/** El SDL vive en un .graphql: es la fuente que también usa la composición del supergrafo. */
export const SDL_COMPRAS = readFileSync(join(__dirname, "compras.graphql"), "utf8");

export interface DependenciasSubgrafo {
  ordenRepo: IOrdenCompraRepository;
  idempotenciaRepo: IIdempotenciaRepository;
  sagaRepo: ISagaVentaRepository;
  aprobarOrden: AprobarOrdenCompraHandler;
  circuitoProveedor: () => InstantaneaCircuito;
  proveedorRepo: IProveedorRepository;
  proveedores: ProveedoresHandler;
  recibirOrden: RecibirOrdenCompraHandler;
}

/** Errores de regla de negocio: llegan legibles al cliente como BAD_USER_INPUT. */
async function comoSolicitud<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof SolicitudInvalidaError || err instanceof OrdenNoAprobableError) {
      throw new GraphQLError(err.message, { extensions: { code: "BAD_USER_INPUT" } });
    }
    throw err;
  }
}

export function createComprasSubgraphServer(dep: DependenciasSubgrafo): ApolloServer {
  const { ordenRepo, idempotenciaRepo, sagaRepo } = dep;
  const crearOrden = new CrearOrdenCompraHandler(ordenRepo);
  const referenciaProducto = (productoId: string) => ({ __typename: "Producto", id: productoId });

  const resolvers = {
    Query: {
      ordenesCompra: async (_: unknown, args: { estado?: string }) =>
        (await ordenRepo.findAll()).filter(o => !args.estado || o.getEstado() === args.estado).map(mapOrden),
      ordenCompra: async (_: unknown, args: { id: string }) => {
        const item = await ordenRepo.findById(args.id);
        return item ? mapOrden(item) : null;
      },
      ordenesRecientes: async (_: unknown, args: { dias?: number }) =>
        (await ordenRepo.findRecent(args.dias || 7)).map(mapOrden),
      sagaVenta: async (_: unknown, args: { ventaId: string }) => {
        const saga = await sagaRepo.findById(args.ventaId);
        return saga ? mapSaga(saga) : null;
      },
      sagasVenta: async (_: unknown, args: { limite?: number }) =>
        (await sagaRepo.findRecent(args.limite ?? 20)).map(mapSaga),
      estadoProveedor: () => dep.circuitoProveedor(),
      proveedores: async (_: unknown, args: { soloActivos?: boolean }) =>
        (await dep.proveedorRepo.findAll()).filter(p => !args.soloActivos || p.estaActivo()).map(mapProveedor),
      proveedor: async (_: unknown, args: { id: string }) => {
        const p = await dep.proveedorRepo.findById(args.id);
        return p ? mapProveedor(p) : null;
      }
    },
    Mutation: {
      crearOrdenCompra: async (_: unknown, args: any) => mapOrden(await crearOrden.execute({
        proveedorId: args.proveedorId,
        proveedorNombre: args.proveedorNombre,
        detalles: args.detalles
      })),
      aprobarOrdenCompra: (_: unknown, args: { id: string }) => comoSolicitud(async () => {
        const r = await dep.aprobarOrden.execute(args.id);
        return { orden: mapOrden(r.orden), aprobada: r.aprobada, error: r.error ?? null };
      }),
      asignarProveedorOrden: (_: unknown, args: { ordenId: string; proveedorId: string }) =>
        comoSolicitud(async () => mapOrden(await dep.proveedores.asignarAOrden(args.ordenId, args.proveedorId))),
      recibirOrdenCompra: (_: unknown, args: { id: string; lotes: any[] }) =>
        comoSolicitud(async () => mapOrden(await dep.recibirOrden.execute(args.id, args.lotes))),
      registrarProveedor: (_: unknown, args: { input: any }) =>
        comoSolicitud(async () => mapProveedor(await dep.proveedores.registrar(args.input))),
      actualizarProveedor: (_: unknown, args: { id: string; input: any }) =>
        comoSolicitud(async () => mapProveedor(await dep.proveedores.actualizar(args.id, args.input))),
      cambiarEstadoProveedor: (_: unknown, args: { id: string; activo: boolean }) =>
        comoSolicitud(async () => mapProveedor(await dep.proveedores.cambiarEstado(args.id, args.activo))),
      verificarIdempotencia: async (_: unknown, args: { clave: string }) =>
        idempotenciaRepo.registrarSiNoExiste(new ClaveIdempotencia(args.clave), JSON.stringify({ verified: true }))
    },
    OrdenDeCompra: {
      __resolveReference: async (reference: { id: string }) => {
        const item = await ordenRepo.findById(reference.id);
        return item ? mapOrden(item) : null;
      }
    },
    DetalleOrden: {
      producto: (d: { productoId: string }) => referenciaProducto(d.productoId)
    },
    LoteRecibido: {
      producto: (l: { productoId: string }) => referenciaProducto(l.productoId)
    },
    ItemSaga: {
      producto: (i: { productoId: string }) => referenciaProducto(i.productoId)
    },
    SagaVenta: {
      ordenReposicion: async (s: { ordenReposicionId?: string }) => {
        if (!s.ordenReposicionId) return null;
        const orden = await ordenRepo.findById(s.ordenReposicionId);
        return orden ? mapOrden(orden) : null;
      }
    }
  };

  const schema = buildSubgraphSchema([{ typeDefs: gql(SDL_COMPRAS), resolvers: resolvers as any }]);
  return new ApolloServer({ schema });
}

function mapOrden(o: OrdenDeCompra) {
  return {
    id: o.getOrdenId(),
    proveedorId: o.getProveedorId(),
    proveedorNombre: o.getProveedorNombre(),
    estado: o.getEstado(),
    fechaEmision: o.getFechaEmision().toISOString(),
    montoTotal: o.calcularMontoTotal(),
    ventaOrigenId: o.getVentaOrigenId() ?? null,
    motivoAnulacion: o.getMotivoAnulacion() ?? null,
    confirmacionProveedor: o.getConfirmacionProveedor() ?? null,
    ultimoError: o.getUltimoError() ?? null,
    fechaRecepcion: o.getFechaRecepcion()?.toISOString() ?? null,
    lotesRecibidos: o.getLotesRecibidos(),
    detalles: o.getDetalles()
  };
}

function mapProveedor(p: Proveedor) {
  const d = p.datos();
  return { ...d, id: d.proveedorId, contacto: d.contacto ?? null, telefono: d.telefono ?? null, email: d.email ?? null };
}

function mapSaga(s: SagaVenta) {
  return {
    ventaId: s.getVentaId(),
    estado: s.getEstado(),
    motivo: s.getMotivo() ?? null,
    ordenReposicionId: s.getOrdenReposicionId(),
    items: s.getItems(),
    historial: s.getHistorial(),
    creadaEn: s.getCreadaEn().toISOString(),
    actualizadaEn: s.getActualizadaEn().toISOString()
  };
}
