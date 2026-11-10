/**
 * Agregado Proveedor (droguería). Solo un proveedor activo puede recibir
 * órdenes nuevas o asignarse a un borrador.
 */
export interface DatosProveedor {
  proveedorId: string;
  nombre: string;
  nit: string;
  contacto?: string;
  telefono?: string;
  email?: string;
  /** Días hábiles que suele tardar en entregar. */
  diasEntrega: number;
  activo: boolean;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class Proveedor {
  private constructor(private readonly d: DatosProveedor) {}

  public static registrar(datos: Omit<DatosProveedor, "activo" | "proveedorId"> & { proveedorId?: string }): Proveedor {
    const proveedorId = datos.proveedorId?.trim() || `PROV-${Proveedor.slug(datos.nombre)}`;
    const p = new Proveedor({ ...datos, proveedorId, activo: true });
    p.validar();
    return p;
  }

  public static rehidratar(datos: DatosProveedor): Proveedor {
    return new Proveedor({ ...datos });
  }

  public actualizar(cambios: Partial<Omit<DatosProveedor, "proveedorId" | "activo">>): void {
    Object.assign(this.d, Object.fromEntries(Object.entries(cambios).filter(([, v]) => v !== undefined)));
    this.validar();
  }

  public activar(): void { this.d.activo = true; }
  public desactivar(): void { this.d.activo = false; }

  public exigirActivo(): void {
    if (!this.d.activo) throw new Error(`El proveedor ${this.d.nombre} está inactivo`);
  }

  private validar(): void {
    if (!this.d.nombre?.trim()) throw new Error("El proveedor necesita un nombre");
    if (!/^\d{5,15}$/.test(this.d.nit ?? "")) throw new Error("El NIT debe tener entre 5 y 15 dígitos");
    if (this.d.email && !EMAIL.test(this.d.email)) throw new Error(`Email inválido: ${this.d.email}`);
    if (!Number.isInteger(this.d.diasEntrega) || this.d.diasEntrega < 0 || this.d.diasEntrega > 90) {
      throw new Error("Los días de entrega deben ser un entero entre 0 y 90");
    }
    this.d.nombre = this.d.nombre.trim();
  }

  private static slug(nombre: string): string {
    return String(nombre ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "")
      .toUpperCase().replace(/[^A-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "SIN-NOMBRE";
  }

  public datos(): Readonly<DatosProveedor> { return { ...this.d }; }
  public getId(): string { return this.d.proveedorId; }
  public getNombre(): string { return this.d.nombre; }
  public estaActivo(): boolean { return this.d.activo; }
}
