import { ChangeDetectionStrategy, Component, Input, OnInit, computed, signal } from "@angular/core";
import { CommonModule } from "@angular/common";

interface Lote { id: string; numeroLote: string; fechaVencimiento: string; stockDisponible: number; }
interface Producto {
  id: string; codigoBarras: string; nombreComercial: string; stockTotal: number;
  stockMinimo: number; bajoStockMinimo: boolean; lotes: Lote[];
}
type Semaforo = "VENCIDO" | "POR_VENCER" | "VIGENTE";
interface FilaLote extends Lote { producto: string; codigoBarras: string; semaforo: Semaforo; diasRestantes: number; bajoMinimo: boolean; }

const DIA = 86_400_000;
const CONSULTA = `{ productos { id codigoBarras nombreComercial stockTotal stockMinimo bajoStockMinimo
  lotes { id numeroLote fechaVencimiento stockDisponible } } }`;

/**
 * Control de lotes y trazabilidad (Angular 18, componente standalone con signals).
 *
 * Se publica como Custom Element <mf-inventario-element> y el shell React lo
 * monta sin saber que es Angular. Corre sin zone.js (zoneless): los signals
 * notifican a Angular qué repintar, así que no se parchean las APIs globales
 * del navegador que comparte con React.
 */
@Component({
  selector: "farma-inventario",
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    :host { display: block; font-family: inherit; }
    .barra { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; align-items: center; }
    input, select { padding: 6px 8px; border: 1px solid #ccc; border-radius: 4px; }
    table { width: 100%; border-collapse: collapse; font-size: 14px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid #eee; text-align: left; }
    th { background: #f5f5f5; cursor: pointer; user-select: none; }
    .VENCIDO { color: #c62828; font-weight: bold; }
    .POR_VENCER { color: #ef6c00; font-weight: bold; }
    .VIGENTE { color: #2e7d32; }
    .resumen { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 14px; }
    .resumen div { background: #f5f5f5; border-radius: 8px; padding: 10px; }
    .resumen strong { display: block; font-size: 22px; }
    .error { background: #ffebee; padding: 10px; border-radius: 6px; }
    .angular { font-size: 11px; color: #c3002f; }
  `],
  template: `
    <p class="angular">Componente Angular {{ version }} · zoneless · Custom Element</p>

    <div class="resumen" *ngIf="!error()">
      <div><small>Lotes vigentes</small><strong>{{ conteo().VIGENTE }}</strong></div>
      <div><small>Vencen en {{ diasAlerta() }} días</small><strong class="POR_VENCER">{{ conteo().POR_VENCER }}</strong></div>
      <div><small>Vencidos con stock</small><strong class="VENCIDO">{{ conteo().VENCIDO }}</strong></div>
      <div><small>Productos bajo mínimo</small><strong>{{ bajoMinimo() }}</strong></div>
    </div>

    <div class="barra">
      <input placeholder="Filtrar por lote, producto o código…" [value]="filtro()" (input)="filtro.set($any($event.target).value)" />
      <select [value]="soloEstado()" (change)="soloEstado.set($any($event.target).value)">
        <option value="">Todos los estados</option>
        <option value="VENCIDO">Vencidos</option>
        <option value="POR_VENCER">Por vencer</option>
        <option value="VIGENTE">Vigentes</option>
      </select>
      <label>Alerta a <input type="number" min="1" max="365" style="width:60px" [value]="diasAlerta()"
        (input)="diasAlerta.set(+$any($event.target).value || 30)" /> días</label>
      <button (click)="cargar()" [disabled]="cargando()">{{ cargando() ? 'Cargando…' : 'Actualizar' }}</button>
    </div>

    <p class="error" *ngIf="error()">No se pudo consultar el inventario en {{ gatewayUrl }}: {{ error() }}</p>

    <table *ngIf="!error()">
      <thead>
        <tr>
          <th (click)="ordenarPor('producto')">Producto</th>
          <th (click)="ordenarPor('numeroLote')">Lote</th>
          <th (click)="ordenarPor('fechaVencimiento')">Vencimiento (FEFO)</th>
          <th (click)="ordenarPor('stockDisponible')">Stock</th>
          <th>Estado</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let f of filas(); trackBy: porId">
          <td>{{ f.producto }} <small *ngIf="f.bajoMinimo" class="VENCIDO">· bajo mínimo</small></td>
          <td>{{ f.numeroLote }}</td>
          <td>{{ f.fechaVencimiento }}</td>
          <td>{{ f.stockDisponible }}</td>
          <td [class]="f.semaforo">
            <ng-container [ngSwitch]="f.semaforo">
              <span *ngSwitchCase="'VENCIDO'">Vencido hace {{ -f.diasRestantes }} d — no vendible</span>
              <span *ngSwitchCase="'POR_VENCER'">Vence en {{ f.diasRestantes }} d</span>
              <span *ngSwitchDefault>Vigente</span>
            </ng-container>
          </td>
        </tr>
        <tr *ngIf="filas().length === 0 && !cargando()"><td colspan="5">Sin lotes que coincidan.</td></tr>
      </tbody>
    </table>
  `
})
export class InventarioComponent implements OnInit {
  /** Atributo del Custom Element: gateway-url="http://…/graphql". */
  @Input() gatewayUrl = "http://localhost:4000/graphql";

  readonly version = "18";
  readonly productos = signal<Producto[]>([]);
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly filtro = signal("");
  readonly soloEstado = signal<"" | Semaforo>("");
  readonly diasAlerta = signal(30);
  readonly orden = signal<{ campo: keyof FilaLote; asc: boolean }>({ campo: "fechaVencimiento", asc: true });

  private readonly todas = computed<FilaLote[]>(() => {
    const hoy = new Date(new Date().toISOString().slice(0, 10)).getTime();
    return this.productos().flatMap((p) => p.lotes.map((l) => {
      const dias = Math.round((new Date(l.fechaVencimiento).getTime() - hoy) / DIA);
      const semaforo: Semaforo = dias < 0 ? "VENCIDO" : dias <= this.diasAlerta() ? "POR_VENCER" : "VIGENTE";
      return { ...l, producto: p.nombreComercial, codigoBarras: p.codigoBarras, semaforo, diasRestantes: dias, bajoMinimo: p.bajoStockMinimo };
    }));
  });

  readonly conteo = computed(() => {
    const c = { VIGENTE: 0, POR_VENCER: 0, VENCIDO: 0 };
    for (const f of this.todas()) if (f.stockDisponible > 0) c[f.semaforo]++;
    return c;
  });

  readonly bajoMinimo = computed(() => this.productos().filter((p) => p.bajoStockMinimo).length);

  readonly filas = computed(() => {
    const q = this.filtro().trim().toLowerCase();
    const estado = this.soloEstado();
    const { campo, asc } = this.orden();
    return this.todas()
      .filter((f) => !estado || f.semaforo === estado)
      .filter((f) => !q || `${f.producto} ${f.numeroLote} ${f.codigoBarras}`.toLowerCase().includes(q))
      .sort((a, b) => (a[campo] > b[campo] ? 1 : a[campo] < b[campo] ? -1 : 0) * (asc ? 1 : -1));
  });

  ngOnInit(): void {
    void this.cargar();
  }

  async cargar(): Promise<void> {
    this.cargando.set(true);
    this.error.set(null);
    try {
      const res = await fetch(this.gatewayUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: CONSULTA })
      });
      const cuerpo = await res.json();
      if (cuerpo.errors) throw new Error(cuerpo.errors.map((e: { message: string }) => e.message).join("; "));
      this.productos.set(cuerpo.data.productos);
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    } finally {
      this.cargando.set(false);
    }
  }

  ordenarPor(campo: keyof FilaLote): void {
    const actual = this.orden();
    this.orden.set({ campo, asc: actual.campo === campo ? !actual.asc : true });
  }

  porId(_: number, f: FilaLote): string {
    return f.id;
  }
}
