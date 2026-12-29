# Muse → Omega → Finanzas KODEX (V6)

## Alcance
La integración registra exclusivamente compras administrativas de Omega. No altera Registrar, Historial, ventas, comisiones, pagos de vendedores, catálogo original ni publicidad. La API nunca realiza transferencias; anota las salidas reales confirmadas en el flujo de caja. El capital observado y los cierres reales anteriores permanecen como fotografías históricas.

Antes de habilitar, aplicar `supabase/omega_muse_integration.sql` en pruebas después de V5, ejecutar `supabase/test_omega_muse_integration.sql` solamente en pruebas y revisar el resultado. Después, previa autorización, aplicar la migración en producción y publicar los archivos web. El propietario activa la conexión desde **Admin → Operaciones → Compras → Sincronización de Omega → Configurar conexión con Muse**. La clave aparece una vez; no incluirla en GitHub, capturas, logs o chats públicos. Rotar/desactivar revoca la clave anterior. Fecha de inicio solicitada por Jhowsse: 29/12/2026, inclusive. El propietario puede definir fecha de inicio y modo de cuenta. El modo más seguro es cuenta verificada por comprobante. Banco por defecto requiere habilitación explícita y comprobante de pago confirmado.

## Endpoint privado de escritura
- Método: POST
- Producción: `https://ltvpjaqafyggenpdbekl.supabase.co/rest/v1/rpc/kodex_omega_sync_v6`
- Pruebas: `https://pktdubphbxuxinpfjojq.supabase.co/rest/v1/rpc/kodex_omega_sync_v6`
- Headers: `Content-Type: application/json`, `apikey: <clave publicable de Supabase del entorno>`. Nunca usar la service role, contraseña de propietario o token de otra cuenta.
- Body JSON (la clave privada se lee del almacén de secretos de Muse, **no** se guarda en este ejemplo):

```json
{
  "p_api_key": "<MUSE_OMEGA_KEY>",
  "p_invoice": {
    "invoice_id": "OMEGA-DEMO-0123",
    "invoice_number": "DEMO-0123",
    "purchase_date": "AAAA-MM-DD",
    "currency": "DOP",
    "total_dop": 15000.00,
    "items": [
      {"product_ref":"SKU-DEMO-01","product_name":"Monitor ficticio","quantity":2,"line_total_dop":10000.00},
      {"product_ref":"SKU-DEMO-02","product_name":"Periférico ficticio","quantity":1,"line_total_dop":5000.00}
    ],
    "payments": [
      {"payment_id":"COMPROBANTE-DEMO-1","confirmed":true,"payment_date":"AAAA-MM-DD","amount_dop":15000.00,"account":"bank"}
    ],
    "receipt": {"confirmed":true,"date":"AAAA-MM-DD","already_counted":false}
  }
}
```

**Ejemplo ficticio. No ejecutar en producción.** Sustituye la fecha y todos los campos por información documental exacta. Nunca envíes valores de muestra, supuestos, contraseñas, correos completos ni datos bancarios personales no necesarios.

## Instrucciones para Muse
1. Ejecutar diariamente. Leer únicamente las facturas de compra de Omega desde el 29/12/2026 (inclusive) o la fecha posterior configurada por el propietario, y volver a revisar las facturas ya enviadas que aún tengan pagos o recepción pendientes. Usar el identificador estable real y número de factura; no inventarlos ni reutilizarlos. Excluir borradores, anulaciones y devoluciones; reportarlas como revisión.
2. Extraer todas las partidas, referencia real de Omega, nombre, cantidad y total final por partida en pesos dominicanos (con impuestos/descuentos incorporados exactamente). Si hay recargos globales, deben distribuirse documentalmente y sumar exactamente al total. Agrupar referencias repetidas; si la información es incompleta, no enviar.
3. Cruzar las facturas con comprobantes de pagos reales. Enviar solo pagos confirmados, con ID único del comprobante, fecha, monto exacto, banco o efectivo. Si no hay evidencia, enviar payments vacío; no inferir pago a partir de la factura. Si una transferencia cubre varias facturas o un comprobante fue usado previamente, reportar para revisión, no inventar IDs distintos.
4. Enviar recepción únicamente cuando las unidades completas se hayan recibido. Si aún no llegaron, omitir receipt. Confirmar si ya están incluidas en un conteo manual; sin certeza, omitir receipt hasta aclararlo. Si llega una recepción parcial, reportar para revisión.
5. Llamar al endpoint una vez por factura. Repetir con el mismo invoice_id, invoice_number y partidas para añadir nuevos pagos o confirmar la recepción, sin cambiar los datos comerciales de la factura. No generar un ID nuevo en reintentos.
6. Interpretar respuesta:
   - synced: pago total confirmado y recepción procesada.
   - pending: factura registrada; revisar warnings y completar los comprobantes/recepciones pendientes cuando estén disponibles.
   - review: posible duplicado, cambio en documento, o comprobante conflictivo; no forzar la carga.
   - ignored: factura anterior al inicio. No reintentar con fecha alterada.
   - HTTP 401/403: credencial revocada o inválida; detener y avisar. Cualquier otro error: no inventar datos ni volver a registrar desde la página; reportar e intentar de nuevo con la misma identidad solo cuando corresponda.
7. Devolver un resumen: facturas sincronizadas, RD$ realmente anotados y unidades añadidas por esta ejecución, más pendientes/conflictos. No reenviar claves ni comprobantes completos.

El sistema registra una fila de Compras por referencia, una salida por pago confirmado, y actualiza inventario una sola vez al confirmar recepción. Los costos adicionales de una línea expresados en centavos se conservan como diferencia de redondeo. Cuando hay abonos, los montos se asignan en orden de líneas para conservar el total exacto, no se generan movimientos por partida. Las modificaciones posteriores al documento original o devoluciones requieren conciliación separada; no se deshacen automáticamente.
