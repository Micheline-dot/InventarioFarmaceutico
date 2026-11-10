/**
 * Módulo expuesto por Module Federation como "mf_inventario/web-component".
 *
 * Al importarlo, arranca una aplicación Angular mínima (sin zone.js) y registra
 * <mf-inventario-element>. El host (shell React) solo tiene que importar este
 * módulo y escribir la etiqueta: no necesita saber nada de Angular.
 *
 * Se compila en modo JIT (@angular/compiler en el navegador): evita depender del
 * CLI de Angular dentro de un monorepo con builds webpack propios.
 */
import "@angular/compiler";
import { provideExperimentalZonelessChangeDetection } from "@angular/core";
import { createApplication } from "@angular/platform-browser";
import { createCustomElement } from "@angular/elements";
import { InventarioComponent } from "./inventario.component";

export const NOMBRE_ELEMENTO = "mf-inventario-element";

export const listo: Promise<void> = (async () => {
  if (customElements.get(NOMBRE_ELEMENTO)) return;
  const app = await createApplication({ providers: [provideExperimentalZonelessChangeDetection()] });
  const elemento = createCustomElement(InventarioComponent, { injector: app.injector });
  customElements.define(NOMBRE_ELEMENTO, elemento);
})();

export default listo;
