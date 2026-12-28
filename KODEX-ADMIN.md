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
