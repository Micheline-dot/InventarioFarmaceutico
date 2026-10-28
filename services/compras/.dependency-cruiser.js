/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'domain-no-depende-de-infraestructura-ni-aplicacion',
      comment: 'Regla DDD: El núcleo del Dominio no puede importar capas de Aplicación ni de Infraestructura',
      severity: 'error',
      from: { path: '^src/domain' },
      to: { path: ['^src/infrastructure', '^src/application'] }
    },
    {
      name: 'aplicacion-no-depende-de-infraestructura',
      comment: 'Regla DDD: La capa de Aplicación depende del Dominio pero no de implementaciones concretas de Infraestructura',
      severity: 'error',
      from: { path: '^src/application' },
      to: { path: '^src/infrastructure' }
    }
  ],
  options: {
    doNotFollow: {
      path: 'node_modules'
    },
    tsPreCompilationDeps: true,
    tsConfig: {
      fileName: 'tsconfig.json'
    }
  }
};
