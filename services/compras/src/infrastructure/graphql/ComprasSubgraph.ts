import { readFileSync } from "fs";
import { join } from "path";
import { ApolloServer } from "@apollo/server";
import { buildSubgraphSchema } from "@apollo/subgraph";
import gql from "graphql-tag";
import { GraphQLError } from "graphql";
import { CrearOrdenCompraHandler } from "../../application/commands/CrearOrdenCompraCommand";
import { AprobarOrdenCompraHandler, OrdenNoAprobableError } from "../../application/commands/AprobarOrdenCompraHandler";
import { OrdenDeCompra } from "../../domain/aggregates/OrdenDeCompra";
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
      estadoProveedor: () => dep.circuitoProveedor()
    },
    Mutation: {
      crearOrdenCompra: async (_: unknown, args: any) => mapOrden(await crearOrden.execute({
        proveedorId: args.proveedorId,
        proveedorNombre: args.proveedorNombre,
        detalles: args.detalles
      })),
      aprobarOrdenCompra: async (_: unknown, args: { id: string }) => {
        try {
          const r = await dep.aprobarOrden.execute(args.id);
          return { orden: mapOrden(r.orden), aprobada: r.aprobada, error: r.error ?? null };
        } catch (err) {
          if (err instanceof OrdenNoAprobableError) {
            throw new GraphQLError(err.message, { extensions: { code: "BAD_USER_INPUT" } });
          }
          throw err;
        }
      },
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
    detalles: o.getDetalles()
  };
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
