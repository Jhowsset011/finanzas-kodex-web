# KODEX ADMIN — instalación y validación

## Regla inviolable
No cambiar registro de ventas, historial, ventas de vendedores, fórmulas, comisiones, pagos ni permisos existentes. Los HTML de Registrar y Dashboard son idénticos a main; app.js únicamente añade seis líneas de navegación, visibilidad, enlace y limpieza de sesión. Ningún módulo nuevo escribe en tablas sales, products, sellers o ad_spend. No se alteran políticas ni triggers originales. No se publica hasta validar con dueño y vendedor.

## Instalación (pendiente)
1. Respaldar la base Supabase y confirmar proyecto y rama main actuales.
2. En SQL Editor, revisar y ejecutar supabase/finance_control.sql, después supabase/admin_erp.sql.
3. En una base de pruebas, verificar RLS: un dueño puede consultar y gestionar las tablas nuevas; un vendedor y un anónimo no pueden leer ni escribir; el historial de auditoría no se puede editar desde el cliente. Validar también sesión, alta, edición, eliminación y exportación.
4. Probar los formularios originales con un vendedor y dueño; comprobar cálculos, historial, pagos y comisiones sin diferencias. No usar ventas reales para pruebas destructivas.
5. Solo después, aprobar PR #1 y verificar publicación en producción. Las tablas nuevas comienzan vacías; no se importan datos históricos automáticamente.

## Módulos disponibles en código
Capital, gastos, retiros, caja y conciliación; resumen ejecutivo; inventario físico y cobertura aproximada, proveedores, órdenes y abonos, clientes/CRM, garantías, campañas, calculadora de precios, competencia, vendedores en consulta, documentos internos, metas, balance y resultado administrativo, asistente de reglas, auditoría, CSV y copia parcial JSON, impresión PDF.

## Límites explícitos
- Inventario es conteo independiente, no stock sincronizado. Compras, abonos, cobros y gastos se anotan también en Capital cuando corresponda. No repetir publicidad ni comisiones como gastos generales.
- Campañas y competencia son de captura manual. No hay conexión automática a Meta, Marketplace, Instagram ni scrapers.
- Asistente por reglas, no IA generativa; no transmite datos externos.
- Documentos no fiscales (sin NCF/e-CF), devoluciones y créditos son registros informativos, no alteran ventas. Contabilidad estimada, no sustituye estados fiscales.
- Exportación CSV compatible con Excel y PDF por impresión. Copia JSON administrativa parcial, no respaldo completo ni restauración automática. Programar respaldos reales de Supabase por separado.
- Auditoría de nuevas tablas únicamente, últimos 1,000 cambios en pantalla. No se cambian permisos originales.
- Cierres de capital requieren saldos reales y deudas; registrar inventario al costo. Si faltan costos o gastos, resultados no definitivos.

## Verificación realizada
Sintaxis JavaScript; identificadores HTML; comparación de módulos Registrar y Dashboard exactamente iguales al main; comparación de app.js retirando solo seis hooks comunes; escrituras limitadas a tablas nuevas; pruebas simuladas de ventas RD$200,000, margen 60,000, publicidad 12,000, gastos 8,000, retiros 30,000, resultado 40,000, retenido y variación de capital 10,000; presupuesto, cuentas por pagar, métricas de campaña y protección CSV frente a fórmulas.
No se probaron interfaz en navegador, RLS efectivo ni migraciones contra Supabase real.

## Rediseño V2 (2026-12-28)
El dueño observó que los formularios y los dieciséis módulos estaban apilados en Capital. Ahora el acceso Admin abre un resumen ejecutivo independiente, un menú lateral agrupado y un selector de módulo para pantallas pequeñas. Finanzas tiene sus propias pantallas de resumen, movimientos, flujo/conciliación, cierres y presupuesto. El resto usa vistas individuales, listas con búsqueda, detalles y formularios bajo demanda. El catálogo existente ofrece sugerencias de referencia en modo solo lectura; el conteo de inventario puede sugerir nombre y costo del catálogo, que el dueño revisa antes de guardar.

No se cambian las migraciones, app.js, styles.css, los cálculos existentes ni los HTML de Registrar y Dashboard. Solo se modifican los HTML/JS/CSS de administración y la etiqueta del acceso propietario. La base aislada finanzas-kodex-pruebas ya contiene la estructura y datos ficticios; las dos migraciones se aplicaron allí. Las pruebas SQL transaccionales validaron RLS de 13 tablas, CRUD de 12 tablas para dueño, vendedor y anónimo bloqueados, auditoría no editable, además de regresión de costo, historial y pagos de ventas ficticias antes/después. El inicio de sesión de dueño en V1 fue confirmado. V2: sintaxis, comparación de los módulos protegidos y navegación/renderizado con DOM simulado comprobados. Queda pendiente la revisión visual y funcional en el navegador real (no se dispone de su archivo local en la automatización), sesión de vendedor real, respaldo de producción y posterior aprobación. No publicar ni fusionar hasta completar las pruebas.

## Rediseño V3 (2026-12-28)
- Menú de administración plegable en escritorio, con iconos y grupos accesibles; selector de módulos en móvil.
- Resumen ejecutivo con capital destacado y gráfico interactivo por período: cierres observados (incluye apertura exacta si existe), resultado neto diario estimado, gastos (publicidad + gastos operativos) y rentabilidad diaria sobre ventas. Sin datos inventados ni interpolación; se excluyen días sin ventas de la rentabilidad.
- Formularios en diálogos nativos, búsqueda y filtros de fechas, estados, producto y categoría según los campos disponibles; categoría de catálogo en solo lectura. Sugerencias por referencia/nombre/ID y breves métricas por módulo. Los filtros de registros no alteran totales del período ni las tablas de análisis complementarias.
- Alertas de gasto excesivo respecto al margen disponible, vencimientos, antigüedad, seguimiento y presupuesto. La antigüedad usa el umbral de 45 días ya definido en V2, no un cálculo de rotación exacta.
- Validación V3: sintaxis, navegación de 21 pantallas, diálogos, filtros, cálculos de gráficos y bloqueo de navegación del vendedor en DOM simulado; app.js y styles.css idénticos a V2 y HTML fuera de Administración idéntico. No se modificaron migraciones ni producción. Revisión visual y funcional real, respaldo y autorización para publicar siguen pendientes.

## Rediseño V4 (2026-12-28)
Se elimina la segunda barra lateral independiente. El menú administrativo se integra físicamente debajo de Admin en la navegación original Registrar / Dashboard / Admin. Al entrar en Admin, la barra lateral crece para mostrar los grupos y sus módulos; al pulsar Admin nuevamente o la acción de ocultar, vuelve a su ancho compacto sin cambiar de pantalla. Al regresar a Registrar o Dashboard se restauran los estilos originales. En móvil Admin despliega el mismo menú sobre la barra inferior y se cierra al elegir un módulo, pulsar fuera o Escape. El menú permanece oculto para vendedores; se conservan las verificaciones de rol y las políticas RLS anteriores. No se modifica app.js, styles.css, formularios originales, permisos, cálculos ni migraciones. Pruebas de sintaxis, comparación exacta de pantallas de venta, 21 pantallas, plegado escritorio/móvil y bloqueo por rol en DOM simulado superadas. Revisión visual en Chrome real pendiente; no publicar ni fusionar antes de respaldo y aprobación.

## V5 — Compra integrada (caja e inventario)

1. Aplicar primero `supabase/purchase_integration.sql` exclusivamente en la base de destino, después de verificar el proyecto. Es aditiva: conserva registros históricos y solo trabaja en las tablas administrativas.
2. Publicar los archivos web de esta versión juntos. Las ventas, comisiones, historial y acceso de vendedores no cambian; `app.js` y `styles.css` permanecen idénticos.
3. En Admin > Operaciones > Compras, registrar factura/referencia, producto, unidades, costo y extras. Indicar cuánto se pagó y cuenta bancaria/efectivo; si ya existe esa salida, seleccionar el movimiento coincidente del mes correspondiente.
4. Si el estado es Recibida, indicar si se debe sumar al inventario o si esas unidades ya se incluyeron en un conteo anterior. La recepción crea o incrementa una fila de inventario por referencia y actualiza el costo promedio ponderado, incluyendo extras.
5. Las órdenes sin recepción no aumentan inventario; una compra sin pago no genera salidas. Los abonos posteriores generan solo la diferencia del pagado acumulado. Los pagos y recepciones antiguas no se duplican automáticamente. Las ventas originales no descuentan el inventario físico.
6. Los movimientos vinculados no se editan ni eliminan directamente. Las devoluciones o correcciones de pagos y recepción necesitan una conciliación aparte; no están automatizadas en V5.

Prueba ejecutada en la base separada `finanzas-kodex-pruebas`: pago por banco y efectivo, abono, recepción con inventario existente y nuevo, costo promedio, vínculo con movimiento previo, prevención de duplicado y reintentos, bloqueo a vendedor y protección de movimientos/recepciones. Datos de prueba revertidos; hash de ventas y vendedores sin cambios. Formulario y navegación comprobados en DOM simulado.

## V6 — muse / Omega
Se incorpora un endpoint RPC de escritura con credencial dedicada, rotación y revocación por propietario, corte por fecha e importación multirenglón. Los pagos confirmados generan una salida por comprobante, y la recepción confirmada actualiza una sola vez el conteo y costo promedio; la compra queda pendiente mientras no llegue la mercancía o no se confirme el pago. No se sobreescriben cierres observados ni las tablas originales. V5 manual permanece disponible, pero los registros de Muse se protegen contra ediciones o eliminaciones desde la interfaz normal. Ver MUSE-OMEGA.md para protocolo y requisitos de evidencia. No publicar sin probar la migración y casos de integración en staging ni autorizar la activación.

## V7 — rutina simple del propietario

El menú de Admin tiene seis opciones directas: Inicio, Movimientos, Compras, Inventario, Cierre de caja y Reportes. Los módulos previamente disponibles permanecen en Administración avanzada. Cada acceso principal incluye «¿Cómo uso esta sección?». Muse puede continuar registrando compras con el usuario del propietario; el endpoint V6 queda disponible dentro de opciones avanzadas de Compras, sin activarlo ni cambiar sus permisos.

El cierre de caja diario usa una tabla nueva e independiente `admin_cash_closings`. El servidor calcula el saldo inicial desde el último cierre diario o cierre de capital anterior (más los movimientos registrados en días intermedios); el saldo esperado solo usa movimientos reales en `finance_movements`. Si no hay saldo inicial, se guarda un punto de partida sin inventar diferencias. El propietario ingresa únicamente banco y efectivo reales, excluyendo fondos personales. Se guardan los importes y una instantánea de cálculo, no se crean movimientos ni se alteran ventas, inventario, pagos ni cierres de capital. Las correcciones previas requieren revisar los cierres siguientes. Los cierres completos de capital siguen en Administración avanzada.

Antes del despliegue aplicar `supabase/daily_cash_closing.sql` (después de V6) y ejecutar `supabase/test_daily_cash_closing.sql` **solo en staging**. El nuevo módulo restringe las operaciones al propietario; la tabla solo permite lectura al propietario, el guardado usa RPC y detecta instantáneas desactualizadas.

## V8 — Inventario automático
- Aplicar `supabase/inventory_sales_v8.sql` después de V7. El inventario de Admin se calcula en lectura: último conteo físico + compras recibidas - ventas registradas desde ese conteo (se usa la fecha de creación, no la fecha de la factura). Los registros originales de ventas, productos, vendedores, pagos y comisiones no se cambian.
- En Admin → Inventario → Cuadrar, confirma las unidades físicas actuales. Cada conteo establece un nuevo inicio sin volver a descontar las ventas anteriores. Las cantidades anteriores a activar V8 permanecen intactas hasta ese conteo.
- El código debe coincidir con una referencia única o ID del catálogo. Las referencias faltantes/ambiguas y los faltantes de stock se muestran para revisar; nunca se asignan por aproximación. El inventario visible no se muestra negativo.
- Las recepciones integradas conservan el inicio del conteo, agregan las unidades y calculan su costo ponderado sobre las existencias disponibles. El inventario se actualiza al entrar, actualizar o periódicamente en la pantalla de Admin; no limita ni altera el registro de venta.
- Validar `supabase/test_inventory_sales_v8.sql` únicamente en la base de pruebas. Los datos ficticios se revierten.
