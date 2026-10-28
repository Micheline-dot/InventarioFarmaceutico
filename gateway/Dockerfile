FROM ghcr.io/apollographql/router:v1.41.0

COPY router.yaml /dist/config/router.yaml
COPY supergraph.graphql /dist/schema/supergraph.graphql

ENV APOLLO_ROUTER_CONFIG_PATH=/dist/config/router.yaml
ENV APOLLO_ROUTER_SUPERGRAPH_PATH=/dist/schema/supergraph.graphql

EXPOSE 4000 9090
CMD ["--config", "/dist/config/router.yaml", "--supergraph", "/dist/schema/supergraph.graphql"]
