import AsyncStorage from "@react-native-async-storage/async-storage";
import { MODELOS_URL, ProductoCatalogo } from "./api";

/**
 * Identificación de productos por cámara (CU-04), en dos niveles:
 *
 *  1. Sin red — código de barras: expo-camera decodifica EAN-13 en el propio
 *     teléfono y se busca en el catálogo guardado localmente. Es exacto y no
 *     necesita modelo ni conexión: cubre el modo avión.
 *  2. Con red — foto de la caja: si no hay código legible, la imagen se envía a
 *     models-service (/vision/classify), que la compara con su catálogo de
 *     referencia y devuelve el producto con su nivel de confianza.
 *
 * El clasificador TFLite en el dispositivo se entrena con
 * ai/vision/export_tflite.py cuando exista un dataset de fotos; hasta entonces
 * la app no simula una inferencia que no hace (la versión anterior devolvía
 * siempre la primera clase tras un setTimeout de 180 ms).
 */
const CLAVE_CATALOGO = "catalogo_productos_v1";

export interface Identificacion {
  producto: ProductoCatalogo | null;
  metodo: "codigo_barras" | "foto_servidor";
  confianza: number;
  requiereConfirmacion: boolean;
  detalle?: string;
}

export class TFLiteVisionService {
  private catalogo: ProductoCatalogo[] = [];

  async guardarCatalogo(productos: ProductoCatalogo[]): Promise<void> {
    this.catalogo = productos;
    await AsyncStorage.setItem(CLAVE_CATALOGO, JSON.stringify(productos));
  }

  async cargarCatalogoLocal(): Promise<ProductoCatalogo[]> {
    if (this.catalogo.length === 0) {
      const guardado = await AsyncStorage.getItem(CLAVE_CATALOGO);
      this.catalogo = guardado ? JSON.parse(guardado) : [];
    }
    return this.catalogo;
  }

  /** Nivel 1: funciona sin conexión. */
  async identificarPorCodigo(codigo: string): Promise<Identificacion> {
    const catalogo = await this.cargarCatalogoLocal();
    const producto = catalogo.find((p) => p.codigoBarras === codigo.trim()) ?? null;
    return {
      producto,
      metodo: "codigo_barras",
      confianza: producto ? 1 : 0,
      requiereConfirmacion: !producto,
      detalle: producto ? undefined : `El código ${codigo} no está en el catálogo local`
    };
  }

  /** Nivel 2: requiere conexión con models-service. */
  async identificarPorFoto(imagenBase64: string): Promise<Identificacion> {
    const res = await fetch(`${MODELOS_URL}/vision/classify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image_base64: imagenBase64 })
    });
    const cuerpo = await res.json();
    if (res.status === 503) {
      return { producto: null, metodo: "foto_servidor", confianza: 0, requiereConfirmacion: true, detalle: cuerpo.detail };
    }
    if (!res.ok) throw new Error(cuerpo.detail ?? `models-service HTTP ${res.status}`);

    const catalogo = await this.cargarCatalogoLocal();
    return {
      producto: catalogo.find((p) => p.codigoBarras === cuerpo.codigo_barras_inferido) ?? null,
      metodo: "foto_servidor",
      confianza: cuerpo.confianza,
      requiereConfirmacion: cuerpo.requiere_confirmacion
    };
  }
}
