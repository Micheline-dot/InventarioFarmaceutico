import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@apollo/server/express4";
import { buildSubgraphSchema } from "@apollo/subgraph";
import gql from "graphql-tag";
import { IOrdenCompraRepository } from "../../domain/repositories/IOrdenCompraRepository";
import { IIdempotenciaRepository } from "../../domain/repositories/IIdempotenciaRepository";
import { CrearOrdenCompraHandler } from "../../application/commands/CrearOrdenCompraCommand";
import { ClaveIdempotencia } from "../../domain/value-objects/ClaveIdempotencia";

const typeDefs = gql`
  extend schema
    @link(url: "https://specs.apollo.dev/federation/v2.0",
          import: ["@key", "@shareable"])

  type OrdenDeCompra @key(fields: "id") {
    id: ID!
    proveedorId: String!
    proveedorNombre: String!
    estado: String!
    fechaEmision: String!
    montoTotal: Float!
    detalles: [DetalleOrden!]!
  }

  type DetalleOrden {
    productoId: String!
    cantidad: Int!
    costoUnitario: Float!
    subtotal: Float!
  }

  type Query {
    ordenesCompra: [OrdenDeCompra!]!
    ordenCompra(id: ID!): OrdenDeCompra
    ordenesRecientes(dias: Int): [OrdenDeCompra!]!
  }

  input DetalleOrdenInput {
    productoId: String!
    cantidad: Int!
    costoUnitario: Float!
  }

  type Mutation {
    crearOrdenCompra(
      proveedorId: String!
      proveedorNombre: String!
      detalles: [DetalleOrdenInput!]!
    ): OrdenDeCompra!
    verificarIdempotencia(clave: String!): Boolean!
  }
`;

export function createComprasSubgraphServer(
  ordenRepo: IOrdenCompraRepository,
  idempotenciaRepo: IIdempotenciaRepository
): ApolloServer {
  const handler = new CrearOrdenCompraHandler(ordenRepo);

  const resolvers = {
    Query: {
      ordenesCompra: async () => {
        const list = await ordenRepo.findAll();
        return list.map(mapOrdenToGql);
      },
      ordenCompra: async (_: unknown, args: { id: string }) => {
        const item = await ordenRepo.findById(args.id);
        return item ? mapOrdenToGql(item) : null;
      },
      ordenesRecientes: async (_: unknown, args: { dias?: number }) => {
        const list = await ordenRepo.findRecent(args.dias || 7);
        return list.map(mapOrdenToGql);
      }
    },
    Mutation: {
      crearOrdenCompra: async (_: unknown, args: any) => {
        const orden = await handler.execute({
          proveedorId: args.proveedorId,
          proveedorNombre: args.proveedorNombre,
          detalles: args.detalles
        });
        return mapOrdenToGql(orden);
      },
      verificarIdempotencia: async (_: unknown, args: { clave: string }) => {
        const clave = new ClaveIdempotencia(args.clave);
        return await idempotenciaRepo.registrarSiNoExiste(clave, JSON.stringify({ verified: true }));
      }
    },
    OrdenDeCompra: {
      __resolveReference: async (reference: { id: string }) => {
        const item = await ordenRepo.findById(reference.id);
        return item ? mapOrdenToGql(item) : null;
      }
    }
  };

  const schema = buildSubgraphSchema([{ typeDefs, resolvers }]);
  return new ApolloServer({ schema });
}

function mapOrdenToGql(o: any) {
  return {
    id: o.getOrdenId(),
    proveedorId: o.getProveedorId(),
    proveedorNombre: o.getProveedorNombre(),
    estado: o.getEstado(),
    fechaEmision: o.getFechaEmision().toISOString(),
    montoTotal: o.calcularMontoTotal(),
    detalles: o.getDetalles()
  };
}
