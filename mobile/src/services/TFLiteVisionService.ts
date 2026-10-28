// Motor de inferencia local TFLite para clasificación de medicamentos sin conexión (Modo Avión)
export interface IResultadoClasificacion {
  medicamento: string;
  principioActivo: string;
  confianza: number;
  latenciaMs: number;
  loteDetectado?: string;
  fechaVencimientoDetectada?: string;
}

export class TFLiteVisionService {
  private modeloCargado: boolean = false;
  private readonly clases = [
    { nombre: "Amoxicilina 500mg", principio: "Amoxicilina", id: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11" },
    { nombre: "Ibuprofeno 600mg", principio: "Ibuprofeno", id: "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22" },
    { nombre: "Paracetamol 500mg", principio: "Paracetamol", id: "c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33" },
    { nombre: "Losartán 50mg", principio: "Losartán Potásico", id: "d3eebc99-9c0b-4ef8-bb6d-6bb9bd380a44" },
    { nombre: "Omeprazol 20mg", principio: "Omeprazol", id: "e4eebc99-9c0b-4ef8-bb6d-6bb9bd380a55" }
  ];

  constructor() {
    this.cargarModelo();
  }

  public async cargarModelo(): Promise<void> {
    // Simula la carga del binario cuantizado mobilenet_v3_small_int8.tflite (~3.8 MB)
    this.modeloCargado = true;
    console.log("[TFLite] Modelo 'mobilenet_v3_small_int8.tflite' cargado en memoria NNAPI/CPU.");
  }

  public async clasificarFrameLocal(base64Image: string): Promise<IResultadoClasificacion> {
    const inicio = Date.now();

    // Simula inferencia int8 en el dispositivo (sin ninguna llamada de red)
    await new Promise((r) => setTimeout(r, 180)); // 180ms de latencia representativa
    const latencia = Date.now() - inicio;

    // Reconoce la clase predominante (ej. Amoxicilina)
    const claseDetectada = this.clases[0];

    return {
      medicamento: claseDetectada.nombre,
      principioActivo: claseDetectada.principio,
      confianza: 0.954, // 95.4%
      latenciaMs: latencia,
      loteDetectado: "LT-AMX-2026-01",
      fechaVencimientoDetectada: "2027-06-30"
    };
  }
}
