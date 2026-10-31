import React, { useState, useEffect } from "react";

const INITIAL_PRODUCTS = [
  {
    id: "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11",
    codigoBarras: "7800012345678",
    nombreComercial: "Amoxicilina 500mg",
    principioActivo: "Amoxicilina",
    concentracion: "500 mg",
    stockTotal: 35,
    stockMinimo: 10,
    requiereReceta: true,
    lotes: [
      { id: "l1", numeroLote: "LT-AMX-2026-01", fechaVencimiento: "2027-06-30", stockDisponible: 20 },
      { id: "l2", numeroLote: "LT-AMX-2025-09", fechaVencimiento: "2026-11-15", stockDisponible: 15 }
    ]
  },
  {
    id: "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22",
    codigoBarras: "7800012345679",
    nombreComercial: "Ibuprofeno 600mg",
    principioActivo: "Ibuprofeno",
    concentracion: "600 mg",
    stockTotal: 50,
    stockMinimo: 15,
    requiereReceta: false,
    lotes: [
      { id: "l3", numeroLote: "LT-IBU-2026-03", fechaVencimiento: "2027-12-31", stockDisponible: 50 }
    ]
  },
  {
    id: "c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33",
    codigoBarras: "7800012345680",
    nombreComercial: "Paracetamol 500mg",
    principioActivo: "Paracetamol",
    concentracion: "500 mg",
    stockTotal: 80,
    stockMinimo: 20,
    requiereReceta: false,
    lotes: [
      { id: "l4", numeroLote: "LT-PAR-2026-05", fechaVencimiento: "2028-01-20", stockDisponible: 80 }
    ]
  },
  {
    id: "d3eebc99-9c0b-4ef8-bb6d-6bb9bd380a44",
    codigoBarras: "7800012345681",
    nombreComercial: "Losartán 50mg",
    principioActivo: "Losartán Potásico",
    concentracion: "50 mg",
    stockTotal: 25,
    stockMinimo: 10,
    requiereReceta: true,
    lotes: []
  },
  {
    id: "e4eebc99-9c0b-4ef8-bb6d-6bb9bd380a55",
    codigoBarras: "7800012345682",
    nombreComercial: "Omeprazol 20mg",
    principioActivo: "Omeprazol",
    concentracion: "20 mg",
    stockTotal: 8,
    stockMinimo: 12,
    requiereReceta: false,
    lotes: [
      { id: "l5", numeroLote: "LT-OME-2026-02", fechaVencimiento: "2026-11-01", stockDisponible: 8 }
    ]
  }
];

export default function AdminProductosApp() {
  const [productos, setProductos] = useState(INITIAL_PRODUCTS);
  const [busqueda, setBusqueda] = useState("");
  const [filtroReceta, setFiltroReceta] = useState(false);
  const [filtroCritico, setFiltroCritico] = useState(false);
  const [mensaje, setMensaje] = useState("");

  // Modales
  const [modalNuevo, setModalNuevo] = useState(false);
  const [modalEditar, setModalEditar] = useState(null);
  const [modalLote, setModalLote] = useState(null);

  // Form Nuevo Producto
  const [nuevoProducto, setNuevoProducto] = useState({
    codigoBarras: "",
    nombreComercial: "",
    principioActivo: "",
    concentracion: "",
    stockMinimo: 10,
    requiereReceta: false
  });

  // Form Nuevo Lote
  const [nuevoLote, setNuevoLote] = useState({
    numeroLote: "",
    fechaVencimiento: "",
    stockInicial: 50
  });

  const notificar = (msg) => {
    setMensaje(msg);
    setTimeout(() => setMensaje(""), 5000);
  };

  // Cargar productos desde GraphQL si el gateway está disponible
  useEffect(() => {
    fetch("http://localhost:4000/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        query: `query {
          productos {
            id
            codigoBarras
            nombreComercial
            principioActivo
            concentracion
            stockTotal
            stockMinimo
            requiereReceta
            lotes {
              id
              numeroLote
              fechaVencimiento
              stockDisponible
            }
          }
        }`
      })
    })
      .then(res => res.json())
      .then(data => {
        if (data?.data?.productos && data.data.productos.length > 0) {
          setProductos(data.data.productos);
        }
      })
      .catch(() => {
        // Fallback local en memoria
      });
  }, []);

  // Crear Producto
  const handleCrear = async (e) => {
    e.preventDefault();
    if (!nuevoProducto.codigoBarras || !nuevoProducto.nombreComercial) {
      alert("Código de barras y nombre comercial son obligatorios");
      return;
    }

    if (productos.some(p => p.codigoBarras === nuevoProducto.codigoBarras.trim())) {
      alert("Ya existe un producto con este código de barras");
      return;
    }

    const prod = {
      id: "prod-" + Date.now(),
      codigoBarras: nuevoProducto.codigoBarras.trim(),
      nombreComercial: nuevoProducto.nombreComercial.trim(),
      principioActivo: nuevoProducto.principioActivo.trim(),
      concentracion: nuevoProducto.concentracion.trim(),
      stockTotal: 0,
      stockMinimo: parseInt(nuevoProducto.stockMinimo) || 10,
      requiereReceta: !!nuevoProducto.requiereReceta,
      lotes: []
    };

    // Intentar persistir en Gateway GraphQL
    try {
      await fetch("http://localhost:4000/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: `mutation ($input: CrearProductoInput!) {
            crearProducto(input: $input) {
              id
              nombreComercial
            }
          }`,
          variables: {
            input: {
              codigoBarras: prod.codigoBarras,
              nombreComercial: prod.nombreComercial,
              principioActivo: prod.principioActivo,
              concentracion: prod.concentracion,
              stockMinimo: prod.stockMinimo,
              requiereReceta: prod.requiereReceta
            }
          }
        })
      });
    } catch (err) {
      // Fallback local
    }

    setProductos([prod, ...productos]);
    setModalNuevo(false);
    setNuevoProducto({
      codigoBarras: "",
      nombreComercial: "",
      principioActivo: "",
      concentracion: "",
      stockMinimo: 10,
      requiereReceta: false
    });
    notificar(`✅ Producto "${prod.nombreComercial}" creado exitosamente.`);
  };

  // Editar Producto
  const handleActualizar = async (e) => {
    e.preventDefault();
    if (!modalEditar) return;

    try {
      await fetch("http://localhost:4000/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: `mutation ($input: ActualizarProductoInput!) {
            actualizarProducto(input: $input) {
              id
              nombreComercial
            }
          }`,
          variables: {
            input: {
              id: modalEditar.id,
              nombreComercial: modalEditar.nombreComercial,
              principioActivo: modalEditar.principioActivo,
              concentracion: modalEditar.concentracion,
              stockMinimo: parseInt(modalEditar.stockMinimo) || 10,
              requiereReceta: !!modalEditar.requiereReceta
            }
          }
        })
      });
    } catch (err) {}

    setProductos(productos.map(p => p.id === modalEditar.id ? { ...p, ...modalEditar } : p));
    notificar(`✅ Producto "${modalEditar.nombreComercial}" actualizado correctamente.`);
    setModalEditar(null);
  };

  // Eliminar Producto
  const handleEliminar = async (prod) => {
    if (prod.stockTotal > 0) {
      alert(`⚠️ No se puede eliminar "${prod.nombreComercial}" porque tiene ${prod.stockTotal} unidades en stock físico.`);
      return;
    }
    if (!window.confirm(`¿Seguro que desea eliminar el producto "${prod.nombreComercial}" del catálogo?`)) {
      return;
    }

    try {
      await fetch("http://localhost:4000/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: `mutation ($id: ID!) { eliminarProducto(id: $id) }`,
          variables: { id: prod.id }
        })
      });
    } catch (err) {}

    setProductos(productos.filter(p => p.id !== prod.id));
    notificar(`🗑️ Producto "${prod.nombreComercial}" eliminado.`);
  };

  // Registrar Lote
  const handleRegistrarLote = async (e) => {
    e.preventDefault();
    if (!modalLote) return;
    if (!nuevoLote.numeroLote || !nuevoLote.fechaVencimiento) {
      alert("El número de lote y la fecha de caducidad son obligatorios.");
      return;
    }

    const cant = parseInt(nuevoLote.stockInicial) || 10;
    const loteItem = {
      id: "lote-" + Date.now(),
      numeroLote: nuevoLote.numeroLote.trim(),
      fechaVencimiento: nuevoLote.fechaVencimiento,
      stockDisponible: cant
    };

    try {
      await fetch("http://localhost:4000/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: `mutation ($input: RegistrarLoteInput!) {
            registrarLote(input: $input) {
              id
              numeroLote
            }
          }`,
          variables: {
            input: {
              productoId: modalLote.id,
              numeroLote: loteItem.numeroLote,
              fechaVencimiento: loteItem.fechaVencimiento,
              stockInicial: cant
            }
          }
        })
      });
    } catch (err) {}

    setProductos(productos.map(p => {
      if (p.id === modalLote.id) {
        return {
          ...p,
          stockTotal: p.stockTotal + cant,
          lotes: [...(p.lotes || []), loteItem]
        };
      }
      return p;
    }));

    setModalLote(null);
    setNuevoLote({ numeroLote: "", fechaVencimiento: "", stockInicial: 50 });
    notificar(`📦 Lote ${loteItem.numeroLote} (+${cant} un.) ingresado a almacén.`);
  };

  // Filtrado
  const productosFiltrados = productos.filter(p => {
    const q = busqueda.toLowerCase();
    const coincideTexto =
      p.nombreComercial.toLowerCase().includes(q) ||
      p.principioActivo.toLowerCase().includes(q) ||
      p.codigoBarras.toLowerCase().includes(q);

    const coincideReceta = !filtroReceta || p.requiereReceta;
    const coincideCritico = !filtroCritico || p.stockTotal <= p.stockMinimo;

    return coincideTexto && coincideReceta && coincideCritico;
  });

  // Métricas
  const totalControlados = productos.filter(p => p.requiereReceta).length;
  const totalCriticos = productos.filter(p => p.stockTotal <= p.stockMinimo).length;
  const totalStockFisico = productos.reduce((acc, p) => acc + p.stockTotal, 0);

  return (
    <div style={{ padding: "10px", background: "white", borderRadius: "10px", boxShadow: "0 2px 10px rgba(0,0,0,0.08)" }}>
      {/* Encabezado */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "2px solid #e0e0e0", paddingBottom: "12px", marginBottom: "15px" }}>
        <div>
          <h2 style={{ margin: 0, color: "#1a237e", display: "flex", alignItems: "center", gap: "8px" }}>
            <span>📋</span> Módulo ADM: Catálogo y Productos Farmacéuticos
          </h2>
          <p style={{ margin: "4px 0 0 0", color: "#616161", fontSize: "14px" }}>
            Administración centralizada de productos, códigos de barras, medicamentos controlados y altas de lotes.
          </p>
        </div>
        <button
          onClick={() => setModalNuevo(true)}
          style={{
            backgroundColor: "#2e7d32",
            color: "white",
            padding: "10px 18px",
            border: "none",
            borderRadius: "6px",
            fontWeight: "bold",
            cursor: "pointer",
            fontSize: "14px",
            display: "flex",
            alignItems: "center",
            gap: "6px"
          }}
        >
          ➕ Nuevo Medicamento
        </button>
      </div>

      {/* Alerta de notificación */}
      {mensaje && (
        <div style={{ padding: "10px 15px", marginBottom: "15px", borderRadius: "6px", backgroundColor: "#e8f5e9", color: "#2e7d32", fontWeight: "bold", border: "1px solid #c8e6c9" }}>
          {mensaje}
        </div>
      )}

      {/* Tarjetas de métricas rápidas */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "12px", marginBottom: "20px" }}>
        <div style={{ padding: "12px", background: "#f5f5f5", borderRadius: "8px", borderLeft: "4px solid #1976d2" }}>
          <div style={{ fontSize: "12px", color: "#616161", textTransform: "uppercase", fontWeight: "bold" }}>Catálogo Total</div>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#1976d2" }}>{productos.length} items</div>
        </div>
        <div style={{ padding: "12px", background: "#f5f5f5", borderRadius: "8px", borderLeft: "4px solid #7b1fa2" }}>
          <div style={{ fontSize: "12px", color: "#616161", textTransform: "uppercase", fontWeight: "bold" }}>Medicamentos con Receta</div>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#7b1fa2" }}>{totalControlados}</div>
        </div>
        <div style={{ padding: "12px", background: "#f5f5f5", borderRadius: "8px", borderLeft: "4px solid #d32f2f" }}>
          <div style={{ fontSize: "12px", color: "#616161", textTransform: "uppercase", fontWeight: "bold" }}>Stock Crítico (Bajo Mínimo)</div>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#d32f2f" }}>{totalCriticos}</div>
        </div>
        <div style={{ padding: "12px", background: "#f5f5f5", borderRadius: "8px", borderLeft: "4px solid #388e3c" }}>
          <div style={{ fontSize: "12px", color: "#616161", textTransform: "uppercase", fontWeight: "bold" }}>Stock Físico Total</div>
          <div style={{ fontSize: "24px", fontWeight: "bold", color: "#388e3c" }}>{totalStockFisico} un.</div>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div style={{ display: "flex", gap: "12px", alignItems: "center", marginBottom: "15px", flexWrap: "wrap", background: "#fafafa", padding: "10px", borderRadius: "6px" }}>
        <input
          type="text"
          placeholder="🔍 Buscar por nombre, principio activo o código..."
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          style={{ flex: 1, minWidth: "250px", padding: "8px 12px", border: "1px solid #ccc", borderRadius: "4px" }}
        />
        <label style={{ display: "flex", alignItems: "center", gap: "6px", cursor: "pointer", fontSize: "14px" }}>
          <input
            type="checkbox"
            checked={filtroReceta}
            onChange={(e) => setFiltroReceta(e.target.checked)}
          />
          💊 Solo medicamentos con receta
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: "6px", cursor: "pointer", fontSize: "14px" }}>
          <input
            type="checkbox"
            checked={filtroCritico}
            onChange={(e) => setFiltroCritico(e.target.checked)}
          />
          ⚠️ Solo stock bajo mínimo
        </label>
      </div>

      {/* Tabla de Productos */}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "14px" }}>
          <thead>
            <tr style={{ background: "#e8eaf6", color: "#1a237e", textAlign: "left" }}>
              <th style={{ padding: "10px", borderBottom: "2px solid #c5cae9" }}>Código</th>
              <th style={{ padding: "10px", borderBottom: "2px solid #c5cae9" }}>Medicamento</th>
              <th style={{ padding: "10px", borderBottom: "2px solid #c5cae9" }}>Principio Activo</th>
              <th style={{ padding: "10px", borderBottom: "2px solid #c5cae9" }}>Concentración</th>
              <th style={{ padding: "10px", borderBottom: "2px solid #c5cae9" }}>Disponibilidad</th>
              <th style={{ padding: "10px", borderBottom: "2px solid #c5cae9" }}>Régimen</th>
              <th style={{ padding: "10px", borderBottom: "2px solid #c5cae9" }}>Lotes</th>
              <th style={{ padding: "10px", borderBottom: "2px solid #c5cae9", textAlign: "center" }}>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {productosFiltrados.length === 0 ? (
              <tr>
                <td colSpan="8" style={{ padding: "20px", textAlign: "center", color: "#9e9e9e" }}>
                  No se encontraron productos que coincidan con la búsqueda.
                </td>
              </tr>
            ) : (
              productosFiltrados.map((p) => {
                const esCritico = p.stockTotal <= p.stockMinimo;
                const sinStock = p.stockTotal === 0;

                return (
                  <tr key={p.id} style={{ borderBottom: "1px solid #eeeeee" }}>
                    <td style={{ padding: "10px", fontFamily: "monospace", color: "#424242" }}>
                      {p.codigoBarras}
                    </td>
                    <td style={{ padding: "10px", fontWeight: "bold", color: "#212121" }}>
                      {p.nombreComercial}
                    </td>
                    <td style={{ padding: "10px", color: "#555" }}>
                      {p.principioActivo || "-"}
                    </td>
                    <td style={{ padding: "10px", color: "#555" }}>
                      {p.concentracion || "-"}
                    </td>
                    <td style={{ padding: "10px" }}>
                      <span
                        style={{
                          padding: "4px 8px",
                          borderRadius: "12px",
                          fontSize: "12px",
                          fontWeight: "bold",
                          backgroundColor: sinStock ? "#ffebee" : esCritico ? "#fff3e0" : "#e8f5e9",
                          color: sinStock ? "#c62828" : esCritico ? "#ef6c00" : "#2e7d32"
                        }}
                      >
                        {p.stockTotal} un. (Mín: {p.stockMinimo})
                      </span>
                    </td>
                    <td style={{ padding: "10px" }}>
                      {p.requiereReceta ? (
                        <span style={{ background: "#f3e5f5", color: "#6a1b9a", padding: "3px 8px", borderRadius: "10px", fontSize: "11px", fontWeight: "bold" }}>
                          🔒 Con Receta
                        </span>
                      ) : (
                        <span style={{ background: "#e0f2f1", color: "#00695c", padding: "3px 8px", borderRadius: "10px", fontSize: "11px" }}>
                          Venta Libre
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "10px" }}>
                      {p.lotes && p.lotes.length > 0 ? (
                        <div style={{ fontSize: "12px" }}>
                          {p.lotes.map((l, i) => (
                            <div key={i} style={{ color: "#616161" }}>
                              • {l.numeroLote} ({l.stockDisponible} un. - Vence: {l.fechaVencimiento})
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span style={{ fontStyle: "italic", color: "#9e9e9e", fontSize: "12px" }}>Sin lotes activos</span>
                      )}
                    </td>
                    <td style={{ padding: "10px", textAlign: "center" }}>
                      <div style={{ display: "flex", gap: "6px", justifyContent: "center" }}>
                        <button
                          title="Ingresar nuevo lote físico"
                          onClick={() => {
                            setModalLote(p);
                            setNuevoLote({ numeroLote: "", fechaVencimiento: "", stockInicial: 50 });
                          }}
                          style={{ padding: "6px 10px", background: "#0288d1", color: "white", border: "none", borderRadius: "4px", cursor: "pointer", fontSize: "12px" }}
                        >
                          + Lote
                        </button>
                        <button
                          title="Editar información"
                          onClick={() => setModalEditar({ ...p })}
                          style={{ padding: "6px 10px", background: "#fbc02d", color: "#333", border: "none", borderRadius: "4px", cursor: "pointer", fontSize: "12px" }}
                        >
                          ✏️
                        </button>
                        <button
                          title="Eliminar producto"
                          onClick={() => handleEliminar(p)}
                          style={{ padding: "6px 10px", background: "#e53935", color: "white", border: "none", borderRadius: "4px", cursor: "pointer", fontSize: "12px" }}
                        >
                          🗑️
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Modal: Nuevo Producto */}
      {modalNuevo && (
        <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }}>
          <div style={{ background: "white", padding: "24px", borderRadius: "8px", width: "450px", maxWidth: "90%" }}>
            <h3 style={{ margin: "0 0 15px 0", color: "#1a237e" }}>➕ Alta de Medicamento en Catálogo</h3>
            <form onSubmit={handleCrear}>
              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Código de Barras *</label>
                <input
                  type="text"
                  required
                  placeholder="ej: 7800012345699"
                  value={nuevoProducto.codigoBarras}
                  onChange={(e) => setNuevoProducto({ ...nuevoProducto, codigoBarras: e.target.value })}
                  style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                />
              </div>

              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Nombre Comercial *</label>
                <input
                  type="text"
                  required
                  placeholder="ej: Azitromicina 500mg"
                  value={nuevoProducto.nombreComercial}
                  onChange={(e) => setNuevoProducto({ ...nuevoProducto, nombreComercial: e.target.value })}
                  style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Principio Activo</label>
                  <input
                    type="text"
                    placeholder="ej: Azitromicina"
                    value={nuevoProducto.principioActivo}
                    onChange={(e) => setNuevoProducto({ ...nuevoProducto, principioActivo: e.target.value })}
                    style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Concentración</label>
                  <input
                    type="text"
                    placeholder="ej: 500 mg"
                    value={nuevoProducto.concentracion}
                    onChange={(e) => setNuevoProducto({ ...nuevoProducto, concentracion: e.target.value })}
                    style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Stock Mínimo de Seguridad</label>
                <input
                  type="number"
                  min="0"
                  value={nuevoProducto.stockMinimo}
                  onChange={(e) => setNuevoProducto({ ...nuevoProducto, stockMinimo: e.target.value })}
                  style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                />
              </div>

              <div style={{ marginBottom: "18px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", fontSize: "13px", fontWeight: "bold", color: "#6a1b9a" }}>
                  <input
                    type="checkbox"
                    checked={nuevoProducto.requiereReceta}
                    onChange={(e) => setNuevoProducto({ ...nuevoProducto, requiereReceta: e.target.checked })}
                  />
                  🔒 Requiere receta médica para su dispensación
                </label>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => setModalNuevo(false)}
                  style={{ padding: "8px 14px", border: "1px solid #ccc", background: "white", borderRadius: "4px", cursor: "pointer" }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  style={{ padding: "8px 18px", border: "none", background: "#2e7d32", color: "white", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}
                >
                  Guardar en Catálogo
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Editar Producto */}
      {modalEditar && (
        <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }}>
          <div style={{ background: "white", padding: "24px", borderRadius: "8px", width: "450px", maxWidth: "90%" }}>
            <h3 style={{ margin: "0 0 15px 0", color: "#1a237e" }}>✏️ Editar Medicamento: {modalEditar.nombreComercial}</h3>
            <form onSubmit={handleActualizar}>
              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Nombre Comercial</label>
                <input
                  type="text"
                  required
                  value={modalEditar.nombreComercial}
                  onChange={(e) => setModalEditar({ ...modalEditar, nombreComercial: e.target.value })}
                  style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "12px" }}>
                <div>
                  <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Principio Activo</label>
                  <input
                    type="text"
                    value={modalEditar.principioActivo}
                    onChange={(e) => setModalEditar({ ...modalEditar, principioActivo: e.target.value })}
                    style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                  />
                </div>
                <div>
                  <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Concentración</label>
                  <input
                    type="text"
                    value={modalEditar.concentracion}
                    onChange={(e) => setModalEditar({ ...modalEditar, concentracion: e.target.value })}
                    style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Stock Mínimo</label>
                <input
                  type="number"
                  min="0"
                  value={modalEditar.stockMinimo}
                  onChange={(e) => setModalEditar({ ...modalEditar, stockMinimo: e.target.value })}
                  style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                />
              </div>

              <div style={{ marginBottom: "18px" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", cursor: "pointer", fontSize: "13px", fontWeight: "bold" }}>
                  <input
                    type="checkbox"
                    checked={modalEditar.requiereReceta}
                    onChange={(e) => setModalEditar({ ...modalEditar, requiereReceta: e.target.checked })}
                  />
                  🔒 Requiere receta médica
                </label>
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => setModalEditar(null)}
                  style={{ padding: "8px 14px", border: "1px solid #ccc", background: "white", borderRadius: "4px", cursor: "pointer" }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  style={{ padding: "8px 18px", border: "none", background: "#1976d2", color: "white", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}
                >
                  Actualizar Datos
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Ingresar Lote */}
      {modalLote && (
        <div style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }}>
          <div style={{ background: "white", padding: "24px", borderRadius: "8px", width: "420px", maxWidth: "90%" }}>
            <h3 style={{ margin: "0 0 8px 0", color: "#0288d1" }}>📦 Ingreso de Lote de Medicamento</h3>
            <p style={{ margin: "0 0 15px 0", color: "#616161", fontSize: "13px" }}>
              Producto: <strong>{modalLote.nombreComercial}</strong> ({modalLote.codigoBarras})
            </p>
            <form onSubmit={handleRegistrarLote}>
              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Número de Lote *</label>
                <input
                  type="text"
                  required
                  placeholder="ej: LT-AMX-2026-99"
                  value={nuevoLote.numeroLote}
                  onChange={(e) => setNuevoLote({ ...nuevoLote, numeroLote: e.target.value })}
                  style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                />
              </div>

              <div style={{ marginBottom: "12px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Fecha de Caducidad / Vencimiento *</label>
                <input
                  type="date"
                  required
                  value={nuevoLote.fechaVencimiento}
                  onChange={(e) => setNuevoLote({ ...nuevoLote, fechaVencimiento: e.target.value })}
                  style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                />
              </div>

              <div style={{ marginBottom: "18px" }}>
                <label style={{ display: "block", fontSize: "13px", fontWeight: "bold", marginBottom: "4px" }}>Cantidad / Unidades que Ingresan *</label>
                <input
                  type="number"
                  min="1"
                  required
                  value={nuevoLote.stockInicial}
                  onChange={(e) => setNuevoLote({ ...nuevoLote, stockInicial: e.target.value })}
                  style={{ width: "100%", padding: "8px", border: "1px solid #ccc", borderRadius: "4px", boxSizing: "border-box" }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px" }}>
                <button
                  type="button"
                  onClick={() => setModalLote(null)}
                  style={{ padding: "8px 14px", border: "1px solid #ccc", background: "white", borderRadius: "4px", cursor: "pointer" }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  style={{ padding: "8px 18px", border: "none", background: "#0288d1", color: "white", borderRadius: "4px", cursor: "pointer", fontWeight: "bold" }}
                >
                  Registrar Lote en Almacén
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
