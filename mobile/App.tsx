// Debe cargarse antes que uuid: provee crypto.getRandomValues en React Native.
import "react-native-get-random-values";
import { v4 as uuidv4 } from "uuid";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, FlatList, SafeAreaView, StyleSheet, Text, TextInput, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { obtenerCatalogo, ItemVenta, Pago, ProductoCatalogo } from "./src/services/api";
import { OfflineQueueService } from "./src/services/OfflineQueueService";
import { TFLiteVisionService } from "./src/services/TFLiteVisionService";

const cola = new OfflineQueueService();
const vision = new TFLiteVisionService();
const PRECIO_POR_DEFECTO = 5;

/**
 * App móvil de mostrador: escanear → ticket → cobrar.
 * Funciona sin conexión: el catálogo queda guardado en el teléfono, el escaneo
 * de códigos es local y las ventas esperan en SQLite hasta poder sincronizarse.
 */
export default function App() {
  const [permiso, pedirPermiso] = useCameraPermissions();
  const [escaneando, setEscaneando] = useState(false);
  const [catalogo, setCatalogo] = useState<ProductoCatalogo[]>([]);
  const [ticket, setTicket] = useState<(ItemVenta & { requiereReceta: boolean })[]>([]);
  const [matricula, setMatricula] = useState("");
  const [pendientes, setPendientes] = useState(0);
  const [estado, setEstado] = useState("");
  const [medio, setMedio] = useState<"EFECTIVO" | "QR">("EFECTIVO");
  const [recibido, setRecibido] = useState("");
  const [referencia, setReferencia] = useState("");

  const sincronizar = useCallback(async () => {
    try {
      const r = await cola.sincronizar();
      setPendientes(r.pendientes);
      if (r.sincronizadas.length) setEstado(`${r.sincronizadas.length} venta(s) sincronizada(s): ${r.sincronizadas.map((s) => s.ticket).join(", ")}`);
      if (r.rechazadas.length) Alert.alert("Ventas rechazadas", r.rechazadas.map((x) => x.motivo).join("\n"));
    } catch (e) {
      setEstado(`Error de sincronización: ${(e as Error).message}`);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const productos = await obtenerCatalogo();
        await vision.guardarCatalogo(productos);
        setCatalogo(productos);
      } catch {
        setCatalogo(await vision.cargarCatalogoLocal());
        setEstado("Sin conexión: usando el catálogo guardado en el teléfono");
      }
      setPendientes((await cola.pendientes()).length);
      await sincronizar();
    })();
    const t = setInterval(sincronizar, 15_000);
    return () => clearInterval(t);
  }, [sincronizar]);

  const alEscanear = async ({ data }: { data: string }) => {
    setEscaneando(false);
    const id = await vision.identificarPorCodigo(data);
    if (!id.producto) {
      Alert.alert("Producto no reconocido", id.detalle ?? data);
      return;
    }
    const p = id.producto;
    setTicket((t) => {
      const existente = t.find((i) => i.productoId === p.id);
      return existente
        ? t.map((i) => (i.productoId === p.id ? { ...i, cantidad: i.cantidad + 1 } : i))
        : [...t, { productoId: p.id, descripcion: p.nombreComercial, cantidad: 1, precioUnitario: PRECIO_POR_DEFECTO, requiereReceta: p.requiereReceta }];
    });
  };

  const total = useMemo(() => Math.round(ticket.reduce((s, i) => s + i.cantidad * i.precioUnitario, 0) * 100) / 100, [ticket]);
  const exigeReceta = ticket.some((i) => i.requiereReceta);

  const cobrar = async () => {
    if (exigeReceta && !matricula.trim()) {
      Alert.alert("Receta requerida", "Ingrese la matrícula del médico.");
      return;
    }
    // Cobro sin integración bancaria: efectivo (con cambio) o QR (con referencia).
    let pagos: Pago[];
    if (medio === "EFECTIVO") {
      const rec = recibido.trim() === "" ? total : Number(recibido);
      if (!(rec >= total)) {
        Alert.alert("Efectivo insuficiente", `Faltan $${(total - rec).toFixed(2)}.`);
        return;
      }
      pagos = [{ medio: "EFECTIVO", monto: total, montoRecibido: rec }];
      if (rec > total) Alert.alert("Cambio", `Entregar $${(rec - total).toFixed(2)}`);
    } else {
      if (referencia.trim().length < 4) {
        Alert.alert("Referencia QR", "Ingrese el número de transacción del QR (mínimo 4 caracteres).");
        return;
      }
      pagos = [{ medio: "QR", monto: total, referencia: referencia.trim() }];
    }
    await cola.encolar({
      pagos,
      idempotencyKey: uuidv4(),
      items: ticket.map(({ productoId, descripcion, cantidad, precioUnitario }) => ({ productoId, descripcion, cantidad, precioUnitario })),
      total,
      medicoMatricula: exigeReceta ? matricula.trim() : null
    });
    setTicket([]);
    setMatricula("");
    setRecibido("");
    setReferencia("");
    setPendientes((await cola.pendientes()).length);
    await sincronizar();
  };

  if (escaneando) {
    if (!permiso?.granted) {
      return (
        <SafeAreaView style={estilos.centro}>
          <Text>Se necesita la cámara para leer códigos de barras.</Text>
          <Button title="Dar permiso" onPress={pedirPermiso} />
        </SafeAreaView>
      );
    }
    return (
      <CameraView style={{ flex: 1 }} barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "code128"] }} onBarcodeScanned={alEscanear} />
    );
  }

  return (
    <SafeAreaView style={estilos.contenedor}>
      <Text style={estilos.titulo}>💊 Farmacia · Mostrador</Text>
      <Text style={estilos.sub}>{catalogo.length} productos en el catálogo local · {pendientes} venta(s) en cola</Text>
      <Button title="📷 Escanear producto" onPress={() => setEscaneando(true)} />
      <FlatList
        style={{ marginVertical: 12 }}
        data={ticket}
        keyExtractor={(i) => i.productoId}
        ListEmptyComponent={<Text style={estilos.sub}>Escanee un código de barras para empezar.</Text>}
        renderItem={({ item }) => <Text>{item.cantidad} × {item.descripcion}{item.requiereReceta ? " (receta)" : ""}</Text>}
      />
      {exigeReceta && <TextInput style={estilos.input} placeholder="Matrícula del médico" value={matricula} onChangeText={setMatricula} />}
      <Text style={estilos.total}>Total: ${total.toFixed(2)}</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button title={medio === "EFECTIVO" ? "● Efectivo" : "Efectivo"} onPress={() => setMedio("EFECTIVO")} />
        <Button title={medio === "QR" ? "● QR" : "QR"} onPress={() => setMedio("QR")} />
      </View>
      {medio === "EFECTIVO"
        ? <TextInput style={estilos.input} keyboardType="decimal-pad" placeholder="Efectivo recibido (vacío = exacto)" value={recibido} onChangeText={setRecibido} />
        : <TextInput style={estilos.input} placeholder="Referencia de la transacción QR" value={referencia} onChangeText={setReferencia} />}
      <Button title="Cobrar" disabled={ticket.length === 0} onPress={cobrar} />
      <View style={{ height: 8 }} />
      <Button title={`Sincronizar (${pendientes})`} onPress={sincronizar} />
      {!!estado && <Text style={estilos.sub}>{estado}</Text>}
    </SafeAreaView>
  );
}

const estilos = StyleSheet.create({
  contenedor: { flex: 1, padding: 20, gap: 6 },
  centro: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  titulo: { fontSize: 22, fontWeight: "bold" },
  sub: { color: "#666" },
  total: { fontSize: 18, fontWeight: "bold", marginVertical: 8 },
  input: { borderWidth: 1, borderColor: "#ccc", borderRadius: 6, padding: 8 }
});
