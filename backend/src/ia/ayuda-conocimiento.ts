// Base de conocimiento del Centro de Ayuda: el manual operativo completo de la
// plataforma Amsodent, en markdown, que se inyecta (con prompt caching) al
// system prompt del endpoint /ia/ayuda. Es la única fuente que DamarIA usa
// para responder "cómo se hace X en el sistema" — no tiene acceso a SQL aquí.
//
// Mantener sincronizado con el manual visual del frontend
// (src/data/manualAyuda.jsx) cuando cambien flujos o módulos.

export const MANUAL_SISTEMA = `
# PLATAFORMA DE GESTIÓN AMSODENT — MANUAL OPERATIVO

Amsodent es una empresa chilena de insumos dentales. Esta plataforma cubre todo su
ciclo comercial: detectar oportunidades en Mercado Público, cotizar, adjudicar,
despachar, facturar, cobrar y pagar comisiones — más productos, inventario,
clientes, RRHH y comunicación interna.

## ROLES Y PERMISOS

Roles: admin (Administrador, ve todo), jefe_ventas (Jefe de Ventas, único no-admin
que ve Comisiones), jefe_ventas_especial (Jefe de Ventas Especial, ve Post-Venta
completa: Seguimiento de Pagos, Cobranza, Factoring; recibe alertas de facturas
vencidas), ventas (Ventas), ventas_especial (Ventas Especial: además Sorteo y
Monitoreo Stock), contabilidad (Contabilidad: correo, chat, Seguimiento de Pagos,
Cobranza, metas).
Además el admin puede crear "perfiles de permisos" a medida (módulo Usuarios) que
asignan módulos específicos a un usuario, por sobre el fallback del rol.
Solo admin (nunca asignable por perfil): Análisis Mercado Público, Recursos
Humanos, Comunicaciones (correo masivo), Monitoreo del Sistema, widget DamarIA
de datos. Desde nov 2026 Proveedores y Órdenes de Compra a proveedores SÍ son
asignables por perfil (permisos "proveedores" y "ordenes_compra", grupo
Abastecimiento); Inventario lo ven todos (mover stock sigue siendo admin).
"Mi Ficha", el "Centro de Ayuda" y el "Repositorio de documentos" (ver y
descargar) los ven todos los usuarios autenticados; subir, editar y eliminar
documentos del repositorio es SOLO de administradores (ya no existe el permiso
"repositorio"). Desde nov 2026 hay dos permisos nuevos asignables por perfil:
"caja" (apertura y cierre de caja; el usuario de la tienda
ventas@amsodentmedical.cl lo tiene siempre) y "recepcion_stock" (Recepción de
stock, grupo Abastecimiento). «Movimiento diario de productos» lo ve quien
tiene "gestion_compras".

## FLUJO DE NEGOCIO COMPLETO (el ciclo de una venta pública)

1. DETECCIÓN — Mercado Público (menú Comercial → Mercado Público): se explora la
   API de Mercado Público por palabra clave, región, estado y fechas. Cada
   resultado se puede agregar al listado interno o tomar directo.
2. TOMA — "Tomar" reserva la postulación para un ejecutivo (máximo 3 tomas
   vigentes por persona; no se pueden tomar vencidas). La toma se publica como
   tarjeta en el Chat Grupal (sala General) y se replica al WhatsApp del equipo.
   Solo quien tomó la postulación puede crear la cotización desde ella.
   Alternativas: marcarla "No aplica" (reversible) o dejarla vencer (se cierra).
3. COTIZACIÓN — "Cargar" abre Nueva Cotización prellenada. Campos clave: código
   (id_licitacion), cliente/entidad (RUT), tipo de cliente (Entidad Pública o
   Cliente Particular), tipo de compra (Compra ágil, Compra directa, Licitación
   0-8 meses, Licitación 9-24 meses, Cliente particular), condición de venta
   (30 días / Contado), lista de precios (1/2/3), flete estimado, ítems con SKU,
   cantidad, precio y COSTO congelado (ese costo es el que leerán los paneles de
   margen para siempre). El margen por línea de ítem es visible para todos.
   Estado inicial: "En espera"; si el margen general es menor a 20% queda
   "Pendiente Aprobación" (sin PDF) hasta que un admin/jefe apruebe.
   AL APROBARSE sale un aviso automático: al vendedor de la cotización (campana
   + correo, con quién la aprobó) y, si la cotización nació de un pedido del
   portal del cliente y es la PRIMERA vez que se aprueba, también al cliente
   (aviso en su portal + correo) para que la revise o pida una modificación.
   AVISOS AL CLIENTE DEL PORTAL (desde el 30-12-2026): el único correo
   automático es el de la creación, una vez, cuando su cotización queda lista
   (si nace pendiente de aprobación, al aprobarla por primera vez). Modificarla
   o volver a aprobarla NO le avisa. Para contarle de un cambio se usa el botón
   «Avisar al cliente» del Detalle de la cotización, junto a «Guardar Cambios»:
   muestra el correo de destino y el mensaje (editable), lo manda por correo y
   lo deja en su portal y en el historial.
   El sistema bloquea cotizar a clientes con facturas en mora.
4. RESULTADO — En el Detalle de la cotización se cambia el estado: Adjudicada,
   Perdida (con motivo), Desierta, Descartada (con motivo) o Cancelada. Al
   adjudicar se confirma el monto y la cotización queda bloqueada para edición.
   Mercado Público la cambia sola cuando publica el resultado (o la orden de
   compra a nuestro nombre), y avisa al vendedor en la campana.
   COTIZACIONES CON HIJAS (desde el 30-12-2026): si el proceso ganado tiene la
   original y una o más hijas (el mismo código con -1, -2…), NO se marca sola,
   porque la oficial puede ser una hija. A quien la creó le llega el aviso
   «Elige la adjudicada»: dice cuáles son, su monto y cuál calza con lo que
   publicó Mercado Público; al abrirlo se ven juntas en Cotizaciones. Se marca
   «Adjudicada» en la que corresponde o se le carga ahí la orden de compra; las
   otras pasan a «Descartada» solas en la siguiente lectura. Una hija descartada
   o cancelada no cuenta. Perdidas y desiertas siguen cambiando solas.
5. ORDEN DE COMPRA DEL CLIENTE — Se sube el documento "orden_compra" (número,
   monto NETO, fecha, PDF). ESTA es la verdad para los paneles: una cotización
   sin OC no cuenta como adjudicada en los indicadores, y la fecha de la primera
   OC es la fecha de adjudicación. "Adjudicado" en paneles = suma de OC (neto).
6. DESPACHO — Se sube la "guia_despacho", que siempre deriva de una OC (fecha,
   empresa de despacho, N° de seguimiento, monto neto, PDF). "Ventas" en paneles
   = suma de guías (neto). Trazabilidad vigila el ciclo OC→guías con SLA de 3
   días hábiles (feriados chilenos incluidos) y muestra el Pendiente por
   Despachar; permite cierre forzado con respaldo. El despacho interno se opera
   en el Portal de Despachos y el Portal del Chofer (estados, evidencia
   fotográfica, firma de recepción).
7. FACTURA — Pública: documento "factura". Particular: "factura_boleta" (el
   comprobante de pago, webpay o efectivo cuelga de ella). TODOS los montos de
   documentos se guardan en NETO; el bruto se calcula ×1,19 al mostrar (la Nota
   de Crédito es la excepción).
8. COBRO — Seguimiento de Pagos calcula el vencimiento = fecha de factura +
   plazo de la condición de venta (Contado = 0, "30 días" = 30). Semáforo:
   Pagada / En plazo / Por vencer / Vencida. Al registrar el pago se digita el
   monto BRUTO y el sistema guarda el neto; queda forma de pago (incluye
   factoring) y días de atraso. Las notas de crédito restan del saldo, igual
   que las MULTAS cursadas a Amsodent (botón "Multa" junto al de nota de
   crédito: monto bruto tal cual, archivo opcional, cuelga de la factura). Botón
   "Correo cobro": genera un borrador con N° OC, guías, factura y datos de
   despacho para copiar o abrir en el correo (nunca se envía solo). Un cron
   diario notifica a los jefe_ventas_especial cuando una factura se vence.
   Lo vencido se gestiona en Cobranza; lo cedido, en Factoring.
9. COSTEO REAL DEL FLETE — En Fletes se cargan los cobros reales de Starken y
   Blue Express y se cruzan por N° de seguimiento contra las guías: flete
   estimado vs cobro real, diferencia y desviación por OC. Se cierra por
   cotización.
10. COMISIONES — Por vendedor y según su canal (definido en Metas):
    Comisión = (Full venta + Full productividad) × multiplicador de margen ×
    multiplicador de conversión, con 4 tablas de tramos por canal. Venta = suma
    de adjudicadas del mes; margen usa el costo congelado del ítem;
    productividad = actividades de la Bitácora; conversión = adjudicadas /
    ingresadas.
11. LECTURA — MARGEN % de los paneles = (venta − costo) / venta sobre los
    ítems de lo adjudicado; costo = el guardado en el ítem, si no el del
    catálogo por SKU y luego por nombre (igual que la cotización: Costo 1 para
    la lista 1, Costo 2 para las listas 2 y 3); las líneas
    sin costo NO entran (el KPI dice qué % de la venta quedó fuera).
    Panel de Indicadores (global y por tipo de cliente), Panel de
    Ejecutivos (por vendedor), Definición de metas (con resumen por canal), y
    Análisis Mercado Público (nuestra oferta vs el ganador).

## MÓDULOS — GRUPO COMERCIAL

### Cotizaciones (/listar)
Listado central de cotizaciones con filtros y acciones. Desde aquí se aprueban
las cotizaciones "Pendiente Aprobación" (margen < 20%). Cada fila abre el
Detalle (/detalle/:id).

### Nueva Cotización (/crear)
Formulario de creación: cliente, tipo de compra, condición de venta, lista de
precios, ítems (buscador por SKU con modal de productos —también por código
de barras—; botón «Pistolear código» (nov 2026), en el encabezado de la
sección «Ítems»: ventana flotante que espera
la lectura de la pistola, busca el producto por su código de barras (o SKU) y
lo agrega con cantidad 1, o le suma una unidad si ya está; queda abierta para
varios productos, Esc la cierra; si nadie tiene el código, avisa que se asigna
en Productos → Editar; también se puede pistolear dentro de una línea, con el
cursor en el selector de SKU o de Producto: encuentra el producto por su código
de barras y lo deja en esa línea con formato, precio y costo; botón "Ficha" en cada
línea para abrir la ficha técnica en PDF del producto: VERDE = ficha completa,
ROJO = incompleta; arriba de los ítems un chip rojo cuenta los productos sin
ficha completa), flete estimado con calculadora por courier, margen por línea
visible para todos. Si hay productos equivalentes se ofrece crear una
cotización hija (jerarquía madre/hija). Puede nacer vinculada a una postulación
de Mercado Público o a una solicitud del portal de stock de clientes.
PRECIOS ADJUDICADOS EN MERCADO PÚBLICO (nov 2026): bajo cada línea con
producto (junto a los botones de arrastrar y agregar ítem), en Nueva Cotización
y en el Detalle, el botón «Precios adjudicados en Mercado Público» abre una
ventana con los procesos de Mercado Público en que hemos cotizado ese producto
y a qué precio se adjudicó cada uno, a nosotros o a otro proveedor. Muestra el
precio típico adjudicado (la mediana) con su rango, la última adjudicación, el
precio con que ganamos, cuánto más abajo quedó el ganador cuando perdimos, y
compara el precio que se está poniendo en la cotización con el típico. Trae un
gráfico en el tiempo (círculo verde = adjudicado a Amsodent, rombo naranjo =
adjudicado a otro, línea punteada = el precio actual) y la tabla de procesos
con fecha, código del proceso (abre nuestra cotización en otra pestaña),
organismo, cantidad, nuestro precio, precio adjudicado, diferencia y ganador.
Filtro: últimos 6 meses (el que viene puesto desde el 17-11-2026), 12 meses,
24 meses o todo el historial; si en los últimos 6 meses no hay procesos, un
botón muestra todo el historial. Lo ve todo el que cotiza; no
muestra costos. De dónde sale: de nuestras cotizaciones públicas con ese
producto (por SKU) y de la ficha que Mercado Público entrega de cada proceso
(la misma del panel Análisis Mercado Público). Si ganamos, el precio adjudicado
es el nuestro; si perdimos una Compra Ágil, es el del proveedor seleccionado
para ese ítem. Marcas: «aprox.» = la línea se reconoció por cantidad u orden
(Mercado Público no identifica nuestro producto, o al postular se ofertó otro
precio que el de la cotización: vale el ofertado allá); «estimado» = el proceso
se cotizó por el total y se aplica a la línea la proporción entre el total
ganador y el nuestro; «atípico» = precio de otro orden que el nuestro (otra
unidad o dato mal ingresado), se muestra pero no entra en las cifras. Los
procesos perdidos sin precio del ganador se pueden mostrar con una casilla. Si
dice que no hay precios, es que nunca cotizamos ese producto en Mercado Público
o que sus procesos aún no tienen resultado. Para el historial de TODO lo
cotizado (también particulares) está el Análisis histórico de productos del
panel Análisis Mercado Público (solo administradores).
FICHAS TÉCNICAS (nov 2026): si algún producto del catálogo tiene la ficha
técnica incompleta, al guardar se avisa y la cotización queda guardada SIN PDF;
se completan las fichas en Productos → Editar y el PDF se genera desde el
Detalle con «PDF Carta». EXCEPCIÓN: el rol admin no queda bloqueado: guarda y
genera el PDF igual, con un aviso que lista las fichas pendientes (el chip
sobre los ítems se le muestra en ámbar en vez de rojo).
TIEMPO DE ENTREGA Y OBSERVACIONES (desde nov 2026): en las cotizaciones de
Mercado Público (entidad pública) el campo «Tiempo de Entrega» (texto libre,
ej. "5 días hábiles desde la orden de compra") y las «Observaciones» son
OBLIGATORIOS; están en la sección Observaciones del formulario. En cliente
particular el tiempo de entrega NO se pide (el campo no aparece) y las
observaciones son opcionales. El tiempo de entrega sale en el PDF debajo de
«Datos para transferencia bancaria».
CLIENTE PARTICULAR (nov 2026): la Nueva Cotización ya no pide «Nombre
Cotización»: la cotización queda con el nombre del cliente. Tampoco lleva
«Tiempo de Entrega».
HASTA DOS ALTERNATIVAS (desde el 8-12-2026; del 3 al 7-12 era una sola): cada
cotización admite DOS cotizaciones alternativas (hijas, «SubID»). Con menos de
dos, al guardar se ofrece crear otra; con dos, ya no, y el servidor rechaza una
tercera diciendo cuáles existen. Llevan el ID de la madre terminado en «-1» y
«-2».

### Detalle de Cotización (/detalle/:id)
La ficha completa: ítems, márgenes, estado, y el árbol de DOCUMENTOS del ciclo:
orden_compra → guia_despacho (con empresa y N° seguimiento) → factura /
factura_boleta → comprobante_pago / webpay / efectivo / nota_credito. Cada
documento lleva número, fecha, monto NETO y PDF adjunto. Además: aprobar margen
(admin/jefe), compartir el Portal del Cliente, exportar PDF de la cotización
(botón «PDF Carta»; desde nov 2026 solo cuando TODOS los productos del catálogo
tienen la ficha técnica completa: si falta alguna, el botón se ve en rojo, dice
cuáles son y no genera el PDF hasta completarlas en Productos → Editar. El rol
admin es la excepción: a él el botón se le ve en ámbar, genera el PDF igual y
el aviso le recuerda qué fichas faltan. «Impresora térmica» no tiene esa
exigencia).
DamarIA puede leer un PDF de factura o guía y precargar sus datos (botón con el
girasol en Trazabilidad).
En una cotización de Mercado Público abierta (En espera) no se puede guardar
ni generar el PDF sin «Tiempo de Entrega» y «Observaciones» (nov 2026); una ya
cerrada (adjudicada, perdida…) que nunca los tuvo se sigue pudiendo guardar.
«Fichas técnicas» (ZIP): desde nov 2026 al pinchar se abre una ventana que
pregunta si se quieren AGREGAR DOCUMENTOS DEL REPOSITORIO (patente, estatutos,
cartas de garantía…): los marcados van en el mismo ZIP, en la carpeta
«Documentos».
Pestaña «Postventa» (desde el 3-12-2026): historia de postventa de la cotización:
cada solicitud con categoría, estado, responsable, documentos afectados y su
línea de tiempo; permite levantar una solicitud nueva ya asociada.
PAGO SIN BOLETA NI FACTURA (desde el 14-12-2026): en una cotización de cliente
particular, el «Comprobante de Transferencia» y el «Pago con tarjeta» exigen
elegir la «Boleta / Factura asociada». Los administradores y quien tenga el
permiso "pago_sin_factura" («Cargar comprobantes de pago sin boleta o factura»,
asignable en un perfil de permisos desde Usuarios) pueden dejarla vacía: sirve
para un pago anticipado. El pago queda como anticipo de la cotización y, cuando
se carga o emite su única boleta o factura, se descuenta de ella; si la cubre,
queda pagada sola. Al resto le sigue saliendo «Debes asociar el comprobante a
la boleta o factura del pago».

### Mercado Público (/licitaciones-disponibles)
Explorador de la API de Mercado Público (búsqueda por texto, región, estado,
fechas) con filtros locales sobre los resultados (texto, tipo, vigencia, rango
de cierre). Acciones por postulación: Tomar (reserva, máx. 3), No aplica,
Cargar → crea la cotización. El botón de crear cotización solo se habilita para
quien tiene la toma. La sincronización nocturna (23:00) trae los resultados de
adjudicación para el Análisis Mercado Público. La ficha de un proceso se abre al
tiro desde una copia guardada (hasta 6 h) y tiene el botón «Actualizar desde
Mercado Público» para pedirla en vivo. «Confirmar postulaciones» encola el
trabajo al ROBOT de Mercado Público y muestra el avance.

### Órdenes de Compra a proveedores (/ordenes-compra) — admin o permiso "ordenes_compra"
OC de COMPRA a proveedores (no confundir con la OC que emite el cliente).
Numeración correlativa #0001, mismo buscador de productos que la cotización,
costo unitario de compra, export a PDF con formato de marca.

### Pagos a proveedores (/pagos-proveedores) — dic 2026
Menú Abastecimiento (desde el 3-12-2026). Sirve para PEDIR el pago de un proveedor y
seguirlo. Entra quien tiene el permiso «pagos_proveedores», «gestion_compras»
u «ordenes_compra», y los administradores; por rol lo tienen jefe_ventas_especial
y contabilidad.
· «Nueva solicitud»: proveedor (del catálogo u otro a mano), concepto, monto
  total, documento de respaldo (factura, boleta, orden de compra u otro, con
  número), fecha de vencimiento, orden de compra asociada, prioridad (normal o
  urgente) y archivos de respaldo opcionales: hasta 10 por solicitud (desde el
  22-12-2026; antes, uno), PDF, imagen o Excel de máx. 10 MB cada uno.
· Tablero de tres columnas: «Solicitudes / Pendientes», «En gestión» y
  «Resueltas» (pagada o rechazada). Al abrir una solicitud se ve su línea de
  tiempo: creación, comentarios con adjuntos, toma, pago, rechazo, reapertura.
  «Resueltas» tiene su propio scroll (desde el 22-12-2026) y muestra más al bajar.
· Eliminar una actividad (desde el 10-12-2026): botón de basurero en cada
  actividad del timeline, con confirmación. Ruth, Damaris y administración
  eliminan cualquiera; los demás, solo sus comentarios. Se borra su adjunto;
  si es de estado (tomada, pago, rechazo) solo sale del timeline, el estado
  de la solicitud no cambia.
· Eliminar la solicitud completa (desde el 10-12-2026): «Eliminar solicitud»
  bajo «Acciones», con confirmación: borra datos, todo el timeline y los
  adjuntos. Ruth, Damaris y administración, cualquiera; quien la pidió, la
  suya mientras siga «Pendiente». No se puede deshacer.
· Quién gestiona: Ruth y Damaris (y los administradores) ven todas, las toman,
  registran el pago (fecha, medio, N° de comprobante, comprobante adjunto) o
  las rechazan con motivo; una resuelta se puede reabrir. Los demás solo ven
  las solicitudes que pidieron.
· Marca en el menú (desde el 17-12-2026): «Pagos a proveedores» lleva en la
  barra lateral el número de solicitudes nuevas por tomar (pendientes). La ven
  Ruth, Damaris y administración; baja al tomarlas, resolverlas o eliminarlas.
· Avisos: la solicitud nueva llega a Ruth y Damaris en la campana y con ventana
  emergente; quien la pidió recibe aviso cuando se toma, paga, rechaza,
  reabre o comenta. No se envía correo.
Requiere la migración 20261203_pagos_proveedores.sql. Los varios archivos por
solicitud, la 20261222_pagos_proveedores_archivos.sql.

### Proveedores (/proveedores) — admin o permiso "proveedores"
Catálogo de proveedores: razón social, RUT, contacto, correo, teléfono, rubro,
MARCAS que distribuye (selector con las marcas del catálogo de productos; se
puede crear una marca nueva escribiéndola) y PALABRAS CLAVE libres. Marcas y
palabras clave entran en el buscador del listado.

### Clientes (/clientes), Mis clientes (/mis-clientes)
Cartera de clientes con RUT, tipo, región/comuna, vendedor asignado. El detalle
del cliente tiene 6 pestañas: resumen (KPIs), cotizaciones, documentos,
actividades, productos y sucursales. "Mis clientes" es la vista reducida con la
cartera propia del ejecutivo. CONDICIONES DE VENTA del cliente (oct 2026):
selección múltiple, «30 días» y/o «Contado» («30 días» solo lo habilita el
rol admin, en cualquier tipo de cliente; un cliente creado por otro rol queda
sin «30 días»). La cotización toma «30 días» si la tiene, si no «Contado».
Venta directa: «Crédito» solo aparece si el cliente tiene «30 días».
GIROS DEL CLIENTE (oct 2026): la ficha admite VARIOS giros (hasta 6; el
primero es el principal; se agregan con Enter o «Agregar», la estrella hace
principal a otro, la × lo quita). La cotización propone el giro principal y
muestra los demás como pastillas para elegir (el campo Giro de la cotización
sigue siendo texto libre y un giro nuevo escrito ahí se suma a la ficha al
guardar). BSALE guarda UN solo texto de giro por cliente (campo activity): al
guardar la ficha con giros distintos, si el RUT ya existe en Bsale se le
actualiza el giro con todos unidos con « / » y el aviso dice cómo fue
(actualizado / el RUT no está en Bsale / falló); si no existe en Bsale, los
giros viajan cuando se cree el cliente al emitirle su primer documento (guía,
factura libre o venta directa). Si la ficha y Bsale dicen giros distintos, al
armar el documento se avisa: sale con el de Bsale (se corrige guardando la
ficha, que lo reenvía, o en Bsale).
GIROS AL EMITIR UNA FACTURA (nov 2026): si la ficha del cliente tiene más de
un giro, la ventana de emisión de la factura muestra «Giros de esta factura»
con una casilla por giro: se marca UNO O MÁS (por defecto, los que el cliente
ya tiene en Bsale si son de la ficha; si no, el principal). Los marcados salen
unidos con « / » en el orden de la ficha y deben caber en 80 caracteres (la
ventana muestra el texto y el conteo). Al emitir, el cliente queda en Bsale con
lo marcado; la simulación lo muestra antes y, si Bsale no acepta el cambio, la
factura no se emite.
GIRO DE LA GUÍA (desde el 17-11-2026): al emitir una GUÍA DE DESPACHO —desde la
orden de compra o una guía libre— si la ficha del cliente tiene más de un giro
aparece «Giros de esta guía» con una casilla por giro; se marcan uno o más
(unidos con « / », hasta 80 caracteres) y ese es el giro con que sale la guía y
el que queda en Bsale. Viene marcado el que el cliente tiene HOY en Bsale
(etiqueta «hoy en Bsale»; si no es de la ficha se ofrece igual, primero): si no
se toca nada, el giro de Bsale no cambia. La simulación muestra el giro elegido
y avisa si cambiará el de Bsale; si Bsale no acepta el cambio, la guía no se
emite. Con cliente nuevo en Bsale lo marcado se escribe en su campo Giro, que
se puede corregir a mano. La factura libre y la venta directa usan la misma
casilla.
QUIÉN CREÓ UN CLIENTE (desde el 27-11-2026): el encabezado de la ficha del
cliente muestra «Creado» (fecha) y «Creado por» (la persona; al pasar el mouse
se ve su correo y la hora). El dato se guarda solo al crear el cliente (desde
Clientes, desde la Bitácora o cuando se crea al guardar una cotización) y no se
puede editar. En los clientes anteriores el dato se recuperó cuando se pudo: si
el cliente nació al guardar una cotización (misma hora, mismo RUT), lo creó
quien hizo esa cotización. Unos 345 clientes antiguos, cargados en masa o
creados a mano, dicen «Sin registro»: no quedó guardado quién los creó. No
confundir con «Ejecutivo» (el vendedor asignado), que sí se puede cambiar.
ASIGNACIÓN DE CARTERA (/asignacion-cartera, solo admin; también con el botón
"Asignar cartera" de Clientes): para repartir clientes entre vendedores EN
MASA. Se filtra por nombre/RUT, tipo, región, vendedor asignado y "le cotiza"
(el vendedor que más cotizaciones le ha hecho a ese cliente), se marcan filas
sueltas, la página o todos los del filtro, se elige el vendedor y se asignan
de una vez (o se les quita el vendedor). Arriba se ve cuántos clientes tiene
cada vendedor. No se puede asignar a un usuario bloqueado. El listado
«Vendedor asignado» (aquí, al crear y al editar un cliente; nov 2026) muestra
SOLO administradores y vendedores cuyo canal en Metas vende a particulares
(vendedor_terreno, tienda, página web, freelance o mixto terreno/mercado); un
vendedor solo de Mercado Público o sin canal asignado no aparece (se arregla
asignándole canal en Metas).

### Bitácora actividades (/bitacora-actividades)
Agenda comercial: visitas, llamadas, reuniones (con enlace de Google Meet
integrado), asociadas a cliente y cotización. Alimenta la PRODUCTIVIDAD del
cálculo de comisiones — si no registras actividades, tu comisión baja.
También registra actividades AUTOMÁTICAS de otros módulos (correos de
cobranza, calendario de cobranza): el sistema les resuelve el cliente por RUT
para que aparezcan en la ficha 360° y en el filtro por cliente.
SINCRONIZACIÓN CON GOOGLE CALENDAR (bidireccional, requiere la cuenta de
Google conectada en «Mi Correo» con el permiso de Calendar): (1) toda
actividad con fecha creada en la bitácora se espeja como evento en el
calendario del usuario (y se actualiza/borra al editarla/eliminarla); (2) AL
ABRIR LA BITÁCORA se importa al instante el calendario del propio usuario, y
además un respaldo automático cada 5 minutos importa el de todas las cuentas
conectadas — entran los eventos del calendario que
tengan AL MENOS OTRO INVITADO (reuniones reales; los recordatorios personales
sin invitados no se importan), sin duplicar y sin re-importar los eventos que
creó el propio sistema. Las importadas llegan como tipo Reunión con la nota
"Importada desde Google Calendar".
CAMPOS PROPIOS DEL FORMULARIO: un administrador puede agregar campos al
formulario de actividad con el botón "Campos del formulario" (texto corto o
largo, número, fecha, lista de opciones, sí/no), marcarlos como obligatorios,
ordenarlos y desactivarlos. Aparecen para todos los usuarios en el formulario
y en el detalle de la actividad. Desactivar un campo lo oculta sin perder lo
ya llenado; eliminarlo borra solo la definición.

### Productos (/productos)
COSTO Y PRECIOS (desde el 17-11-2026): en un producto del catálogo el costo y
las listas YA NO se cambian en su ficha: «Editar producto» los muestra de solo
lectura con el botón «Cambiar en Actualización de precios» (el servidor tampoco
los acepta desde la ficha). Se cambian en la sección «Actualización de precios»
de Productos (pestaña arriba del catálogo y submenú de Productos; permiso
actualizar_precios). Excepción: un producto TRANSITORIO o PENDIENTE DE
APROBACIÓN conserva costo y precios editables en su ficha (es donde se le ponen
por primera vez); al quedar Activo pasa a la regla general. La carga masiva
sigue pudiendo traer precios. NOMBRE DE LA FICHA TÉCNICA (17-11-2026): se
descarga como «Nombre del producto - SKU.pdf» (sin SKU, solo el nombre), suelta
o dentro del ZIP; abierta en otra pestaña desde una cotización trae una barra
con el nombre y un botón «Descargar» que la baja con ese nombre.
Catálogo maestro: SKU, marca, categoría, formato, 3 listas de precios (Lista 3
= Lista 2 × 1,08, solo lectura), precios de campaña, imagen, peso y medidas
(cm³ para el cálculo de flete), ficha técnica en PDF. CÓDIGO DE BARRAS (nov
2026): campo al crear y editar con botón «Pistolear» (deja el campo esperando
la lectura de la pistola; también se tipea); dos productos no pueden compartir
código (al guardar avisa cuál lo tiene); el filtro de SKU del catálogo también
busca por código de barras; migración 20261109_productos_codigo_barra.
BUSCAR POR SKU O SKU MARCA (desde el 30-12-2026): todo buscador de productos que
recibe el SKU acepta también el SKU Marca (código del fabricante, en la ficha del
producto), completo o en parte, sin importar mayúsculas, puntos, guiones ni
espacios: filtro «SKU» del catálogo, selector de SKU y catálogo de cotizaciones
y órdenes de compra, Venta directa, documentos libres y factura, Recepción de
stock, Inventario y traslados, Actualización de precios, márgenes, campañas y
productos equivalentes. El resultado muestra «SKU Marca …» cuando apareció por
ese código. Con pistola o Enter: primero código de barras, después SKU y al
final SKU Marca; si varios productos comparten el SKU Marca no elige solo
(muestra la lista o avisa). «-», «N/D» y «N/A» no cuentan como código. Estados: Activo (con
SKU), Transitorio (sin SKU), Pendiente Aprobación (margen 0-20%), Inactivo.
ESTADO «TEMPORAL» (desde el 19-11-2026): producto de OTRA casa dental creado
desde un pedido del portal («Crear Temporal» en Pedidos del Portal). Existe
para poder cotizar ese pedido, no para entrar al catálogo: no tiene SKU, no va
a Bsale ni al Sheet de precios, y su costo y precios se editan en su ficha. Se
filtra en el catálogo con Estado → Temporal y se puede usar en cotizaciones.
Al asignarle SKU pasa a Activo y sigue el camino normal.
En los productos de la categoría Prevención e Higiene (los del Showroom del
portal) hay un campo VENTA SHOWROOM al crear y en la ficha: el precio sugerido
de venta al público, con la ganancia que le deja al cliente del portal sobre la
lista 2.
Al CREAR un producto todos los campos son obligatorios (excepto el SKU, que lo
asigna un admin); al EDITAR nada es obligatorio salvo la imagen. Ventas puede
editar peso y dimensiones de los Transitorios y Pendientes de Aprobación. Al
usar en una cotización un transitorio con MÁS DE 30 DÍAS de creado, el sistema
pide validar que su costo siga vigente (muestra costo y antigüedad) antes de
agregarlo al ítem; si se corrige en Productos → Editar (otra pestaña), al
guardar los datos nuevos llegan solos al aviso y a las líneas de la cotización
en curso (salvo costo/precio editados a mano en la línea). Carga masiva
por planilla con historial y rollback (deshace esa carga y las posteriores).
ANTES DE IMPORTAR (desde el 02-12-2026) la ventana de Carga Masiva muestra qué
columnas del archivo se van a cargar, cuáles no vienen (no se tocan) y, en
ámbar, las que NO se cargan porque no se reconoce su título. Reconoce los
títulos de la plantilla y también «Producto» (nombre), «Lista 1», «Lista 2»,
«Pesos» y «SKU Marca». NO deja importar si la columna Estado trae algo que no
es un estado (Activo, Inactivo, Transitorio, Temporal, Pendiente Aprobación):
es la señal de que las columnas están en otro orden que sus títulos. Si hay
precios menores o iguales al costo pide confirmarlos con una casilla. Un
producto nuevo sin nombre no se crea y se informa por su SKU, sin afectar al
resto. Para corregir solo precios basta un archivo con sku, lista1 y lista2.
Filtros de completitud: SKU asignado, con/sin peso, con/sin medidas. En la
grilla el botón "Ficha" va en NARANJO con la ficha técnica completa
(presentación, descripción, composición, uso e indicaciones, beneficios, modo
de uso, almacenamiento y datos clave) y en ROJO si faltan campos. Al crear
un producto queda a la vista con botones "Abrir ficha técnica", "Descargar
PDF" y "Ver / editar producto".
BSALE: un producto nuevo con SKU, o uno al que se le asigna SKU, se crea solo
en Bsale: producto (tipo = su categoría), variante con el SKU como código y
precios netos (lista 1 → WEB-PARTICULAR, lista 2 → PRECIO MP). Si el SKU ya
existe en Bsale solo se enlaza. La ficha del producto dice si está en Bsale y
tiene el botón "Enviar a Bsale" para reintentar. En la carga masiva los nuevos
se crean en Bsale en segundo plano. Cambiar después un precio NO lo cambia en
Bsale. TRANSITORIOS (2026-10-07): un producto SIN SKU también se crea en Bsale
(variante sin código); si allá hay uno con el mismo nombre se enlaza. Al
asignarle el SKU después, se le pone a esa misma variante. «Pendientes en
Bsale» (admin, en Productos) envía los que quedaron sin enviar: Simular cuenta
cuántos (por defecto solo los sin SKU) y «Enviar a Bsale» los procesa de a uno
en segundo plano mostrando el avance.
REPORTE «SIN FICHA COMPLETA» (nov 2026): botón «Sin ficha completa (N)» que
descarga en Excel los productos filtrados que tienen SKU pero la ficha técnica
incompleta, con una columna por campo de la ficha («Falta» / «OK»). Son los que
retienen el PDF de las cotizaciones.
ALERTA DE ACTUALIZACIÓN DE PRECIO (nov 2026): cada cambio de costo o de lista
de un producto (al editarlo, en una carga masiva o al deshacer una carga) queda
en su historial (antes → después, quién y cuándo; se ve en la ficha de edición,
bajo la lista de precios). Si cambió una LISTA de precios, todo el equipo
recibe un aviso en la campana ("Precio actualizado: SKU — producto · Lista 1
$25.126 → $26.000"); el costo no se difunde. Los avisos se agrupan: mientras
hay uno sin leer de las últimas horas se actualiza ese. El aviso abre Productos
con el filtro «Precio actualizado: últimos 7 días» (también hay 30 días); la
fecha «Act.» de un precio reciente va resaltada y al pasar el cursor muestra el
antes → después. Requiere la migración 20261105_productos_precio_cambios para
el historial (el aviso sale igual sin ella).
PRECIOS HACIA BSALE (corregido nov 2026): al cambiar la lista 1 o la lista 2 de
un producto con SKU, el precio se actualiza en Bsale (WEB-PARTICULAR y PRECIO
MP). Antes solo viajaba si el producto ya estaba enlazado a Bsale, y casi todo
el catálogo no lo estaba; ahora el producto se enlaza solo por su SKU al
editarlo. Si lo único que cambió son precios, no se toca el nombre que tiene en
Bsale. La carga masiva y deshacer una carga también envían los precios que
cambian. El resultado se ve en el aviso al guardar.
El pie de la ficha técnica lleva el correo lisbeth.riquelme@amsodentmedical.cl
y los dos teléfonos de contacto: +56 9 2641 1469 y +56 9 7286 8713.
MÍNIMO 30 CARACTERES (desde el 3-12-2026): al crear un producto, los textos de la
ficha (presentación, descripción, composición, uso e indicaciones, beneficios,
modo de uso, almacenamiento y datos clave) deben tener al menos 30 caracteres;
un contador bajo cada campo dice cuánto falta. Al editar se exige solo en los
textos que se modifican. No aplica a SKU, ID, nombre ni a datos cortos (marca,
formato, código de barras, medidas).

### Inventario (/inventario) — lo ven todos (oct 2026)
Todos ven el stock; las tarjetas KPI (valorización, unidades…) SOLO los admin
(desde el 22-10-2026 ya no se asignan por perfil); las columnas Costo y
Valorización de la tabla (y su export) solo admin o quien tenga «Ver el costo
de los productos» en su perfil; mover stock, mínimos y cargas, solo admin.
Stock por SKU + libro de movimientos auditable (entrada / salida / ajuste, con
stock resultante estampado y usuario). KPIs: SKUs con stock, unidades,
valorización (stock × costo), bajo mínimo, sin stock. El mínimo se edita en la
tabla misma; el ajuste pide el conteo físico y el sistema calcula el delta.
Carga masiva por planilla (sku, stock, stock_minimo) — cada diferencia queda
como ajuste en el libro. La salida nunca deja stock negativo.
Integración BSALE (donde Amsodent factura): el stock disponible de Bsale se
sincroniza al sistema automáticamente (y con el botón "Sincronizar ahora" de
la tarjeta Bsale); cada cambio queda como ajuste "Sincronización Bsale" en el
libro, y las diferencias de catálogo (SKUs en Bsale sin producto interno y
productos internos sin SKU en Bsale) se listan y exportan a Excel. La
sincronización NO crea ni borra productos.
SUCURSALES Y TRASLADOS (nov 2026): el stock total de cada producto se reparte
entre las sucursales o bodegas propias (pestaña «Sucursales», solo admin:
crear, editar, marcar la principal, desactivar; la principal recibe los
movimientos sin sucursal y la sincronización con Bsale). En Stock, bajo el
nombre del producto se ve el reparto por sucursal y lo que va en tránsito; el
filtro «Sucursal» muestra el stock de una sola. Entradas, salidas, ajustes y
la carga masiva son POR SUCURSAL (por defecto la principal). TRASLADOS
(pestaña «Traslados» y botón «Nuevo traslado»; los hace un admin o quien tenga
«Inventario: traslados entre sucursales» en su perfil): se eligen origen,
destino y productos con cantidad; el stock sale del origen de inmediato y
queda EN TRÁNSITO hasta que alguien lo recibe en el destino («Recibir»); se
puede recibir menos de lo enviado (la diferencia queda como ajuste en el
libro) y un traslado en tránsito se puede anular (vuelve al origen).
«Recibir de inmediato» es para cuando uno mismo lleva la mercadería. El libro
lleva la sucursal de cada movimiento y el stock que quedó en ella; los
traslados aparecen como «Traslado · salida» y «Traslado · entrada» (no cambian
el total). GUÍA DE TRASLADO INTERNO EN BSALE: Bsale mueve mercadería entre sus
sucursales con una guía de despacho de tipo «Traslados internos»; si las dos
sucursales del traslado están asociadas a sucursales de Bsale (se eligen en el
mantenedor), desde la fila del traslado se emite esa guía (botón «Guía Bsale»:
primero Simular, después Emitir; va al SII). Bsale descuenta el origen al
emitirla y el destino sube cuando la recepcionan en Bsale; la sincronización
lo detecta, da el traslado por recibido y deja cada sucursal asociada con el
stock que Bsale tiene en la suya (las bodegas que solo existen en el sistema
no se tocan).

### Venta directa (/venta-directa)
Módulo comercial (2026-10-07) para boletas y facturas al instante: «Nueva
boleta» / «Nueva factura» emite en Bsale y crea sola la cotización con esos
productos. Lista TODAS las ventas directas con documento (PDF y estado en
Bsale), cliente y cotización, total con notas de crédito y débito y pago
(Pagada, Por cobrar, Anulada, Sin emitir); filtros por documento y pago. Cada
fila se despliega con condición, comprobantes, notas (también las hechas a mano
en Bsale), guías y quién la emitió. Por venta: «N. crédito» y, en facturas,
«N. débito». «Emitir guía de despacho» (por defecto si hay cliente) emite la
guía enseguida con las mismas líneas y es la que rebaja el stock. Se abre la
ventana de correo para la boleta/factura; la guía NO se envía por correo cuando
la venta es a cliente particular (toda venta directa sin cotización enlazada lo
es) ni con transporte «Entrega inmediata». La ven
quienes tienen Venta directa o Facturación;
emitir exige rol administración, contabilidad o jefatura de ventas especial.

### Caja (/caja) — nov 2026
APERTURA Y CIERRE DE CAJA de la sala de ventas. Un turno se abre declarando el
fondo en efectivo y se cierra con el arqueo: se cuenta el efectivo y el sistema
dice cuánto debía haber y si cuadra, sobra o falta. Al turno se le asocian SOLO
las ventas directas (boletas y facturas de «Venta directa») que emitió el
usuario de la tienda, ventas@amsodentmedical.cl, desde la apertura; las ventas
de otros usuarios nunca entran a la caja.
Efectivo esperado = fondo inicial + ventas en efectivo + ingresos − egresos
registrados a mano. Tarjeta, transferencia y demás medios se informan por medio
de pago (para cuadrar los vouchers) pero no mueven el efectivo; las ventas a
crédito y las anuladas con nota de crédito no cuentan. El medio de pago sale
del comprobante que la venta directa registra al emitir.
- «Abrir caja»: fondo inicial y observación opcional. Solo una caja abierta.
- «Movimiento de efectivo»: egreso (retiro a banco, gasto menor, devolución en
  efectivo) o ingreso (sencillo, reposición del fondo), con su motivo. Las
  notas de crédito del turno se listan como referencia: si se devolvió
  efectivo, se registra como egreso.
- «Cerrar caja»: muestra el arqueo y pide el efectivo contado; si no calza con
  lo esperado hay que explicar la diferencia. Al cerrar queda la foto del turno.
- Pestaña «Reporte diario» (nov 2026): por DÍA, las ventas directas de la
  tienda separadas por medio de pago —efectivo, tarjeta de débito, tarjeta de
  crédito y otros medios—, con cuántas ventas y cuánto en cada uno; los
  ingresos y egresos de efectivo; el total de movimientos de la caja; y el
  SALDO QUE DEBERÍA QUEDAR EN CAJA = efectivo con que partió el día + ventas en
  efectivo + ingresos − egresos. Cada día se despliega con la cuenta del saldo,
  los turnos y su arqueo, las ventas y los movimientos; el botón de la
  impresora lo imprime o guarda en PDF y «Excel» baja el período completo. Sin
  fechas muestra los últimos 30 días (hasta 92 por consulta). Débito y crédito
  se separan por la forma de pago de Bsale con que se emitió la venta.
- Pestaña «Historial»: turnos cerrados con quién abrió y cerró, fondo, ventas,
  efectivo esperado, contado y el resultado del arqueo; cada uno se despliega
  con sus ventas y movimientos y se descarga en Excel.
Acceso: administradores, el usuario de la tienda (siempre) y los perfiles con
el módulo «Caja». Requiere la migración 20261105_caja.

### Gestión de compras (/gestion-compras) — oct 2026
Admin y quien tenga «Gestión de compras» en su perfil. VENDEDORES (desde el
8-12-2026): el rol vendedor (o el permiso «Gestión de compras: solo mis
cotizaciones») entra y ve SOLO la pestaña «Cotizaciones» con las cotizaciones
en que es el vendedor; no ve compras, proveedores, consolidado ni quiebres. Cotizaciones ADJUDICADAS
desde el 16-10-2026: por producto, lo cotizado, lo despachado en sus guías (de
Bsale), lo que falta despachar y cuánto cubre el stock del inventario. El stock
lo ASIGNA QUIEN COMPRA (desde el 30-12-2026): al desplegar una cotización, la
columna «Asignado» se escribe (hasta lo que tiene por despachar y lo que queda
de stock libre) y se guarda sola; «Stock» muestra lo libre y baja a la vez en
todas las cotizaciones con ese producto. La plataforma ya no reparte nada por
orden de adjudicación: el stock que llega queda libre hasta asignarlo, y lo que
se despacha después descuenta de lo asignado. Los vendedores lo ven sin poder
cambiarlo. KPIs: cotizaciones
por despachar (completas / parciales / por asignar / sin stock), cobertura en % de unidades
(anillo), unidades por comprar y valor estimado a costo neto. Pestaña
«Cotizaciones»: una fila por cotización (cliente, vendedor, neto, fecha, con
stock, faltan, barra de cobertura, estado con semáforo verde/ámbar/azul «Por asignar» —hay stock libre— /rojo) y al
hacer clic el detalle por producto (cotizado, despachado, por despachar, stock,
asignado, falta, costo neto —el del producto en el catálogo—, %); el número
de la cotización abre su detalle en una pestaña nueva y el nombre de un
producto del catálogo abre Editar Producto en otra pestaña (el cruce con el
catálogo es por SKU y, sin SKU, por nombre: un transitorio del catálogo también
enlaza y trae su costo; solo lo que no está en el catálogo queda como texto y
«sin costo»); «Expandir todo» y «Ver en Por comprar». Filtros: búsqueda,
stock (por despachar, con faltantes, completo, parcial, por asignar, sin stock,
despachadas, todas), vendedor, orden y «Adjudicadas desde» (nunca antes del 16-10-2026).
Pestaña «Por comprar»: por SKU, falta, stock, costo, valor estimado, en qué
cotizaciones, con totales al pie; los transitorios sin SKU y lo que no está en
el catálogo siempre por comprar. «Exportar» baja la pestaña visible en CSV.
NOVEDADES nov 2026:
- Columna «OC» (N° de la orden de compra de la cotización). El filtro «Entidad»
  (pública / particular) se retiró el 10-12-2026: «Por comprar» y el
  consolidado traen solo entidades públicas.
- PROVEEDORES POR PRODUCTO: en «Por comprar», la columna «Proveedores» permite
  elegir uno o MÁS proveedores para cada producto (se guarda al marcar; desde
  el mismo desplegable se agrega un proveedor nuevo con su razón social).
- Pestaña «CONSOLIDADO COMPRAS» (por proveedor desde el 17-12-2026; antes era
  una fila por pedido): UNA fila por proveedor y, al desplegarla, el detalle de
  sus pedidos (cotización, cliente, OC, producto, cantidad que falta, valor).
  «Pedido Gestionado» CIERRA LA FILA COMPLETA como un pedido a ese proveedor y
  le da un NÚMERO CORRELATIVO («Pedido N° 12»; se ve en «Ver gestionados», en
  el PDF y en el CSV; lo gestionado antes del 17-12-2026 no tiene número y un
  número deshecho no se reutiliza). Lo que entre después para ese proveedor
  forma una fila nueva. La columna «Cotizaciones» lista las de cada fila. «Ver gestionados»: una fila por cada cierre (proveedor,
  fecha, quién), el más reciente primero; «Deshacer» devuelve sus pedidos a
  pendientes. «PDF» = solicitud de compra con todos los productos de la fila.
  RETIRO DEL PEDIDO (desde el 17-12-2026): un pedido numerado se puede asignar
  a un retiro en Despachos y choferes («Nuevo retiro» → se elige el proveedor
  y, debajo, «Pedidos de compra del proveedor»; un retiro puede llevar varios
  pedidos del mismo proveedor); en «Ver gestionados» su fila muestra «Retiro:
  chofer · estado · día».
  FILAS MINIMIZADAS Y RANGO DE FECHAS (desde el 18-12-2026): las filas del
  Consolidado parten minimizadas; un clic en la fila, o «Expandir todo»,
  muestra el detalle. Dos campos de fecha filtran por rango: en los
  pendientes, «Ingresados desde» y «Hasta» dejan los proveedores con algún
  producto que entró al Consolidado en esas fechas (cada fila dice cuándo
  ingresaron sus productos; la fila se muestra completa); en «Ver
  gestionados», «Gestionados desde» y «Hasta» filtran por el día en que se
  marcó «Pedido Gestionado». «Limpiar filtros» quita el rango.
  Un producto con varios proveedores sale en la fila de cada uno («También
  con …») hasta gestionarlo con alguno; al cerrar una fila con pedidos
  compartidos pregunta si cerrarlos todos o solo los que son únicamente de
  ese proveedor. Avisa cuántos productos por comprar siguen sin proveedor.
  EDITAR EL CONSOLIDADO (desde el 30-12-2026): en el detalle de cada fila,
  «Falta comprar» se puede SUBIR para pedir de más (debajo queda cuánto
  faltaba; en los pendientes no baja de lo que falta) y el basurero ELIMINA la
  línea: sale de la solicitud y del PDF, la cotización no cambia, y se recupera
  con «Eliminadas» → «Restaurar». También en pedidos ya gestionados.
  SIGUE A LA COTIZACIÓN (desde el 30-12-2026): si en la cotización cambian una
  cantidad, eliminan una línea o deja de estar adjudicada, el Consolidado
  pendiente se actualiza. Un pedido ya gestionado no cambia solo (ya se pidió):
  la línea dice «Ya no está en la cotización» para decidir si se elimina.
- «REPARTIR STOCK» (desde el 17-12-2026): lo mismo que «Asignado», de una vez
  para todas las cotizaciones de un producto. En «Por comprar», si un producto
  tiene stock y más de una cotización lo necesita, la columna «Cotizaciones»
  trae el botón: se indica cuántas unidades van a cada una (nunca más de lo que
  tiene por despachar ni más que el stock) y la ventana muestra cuánto le
  faltará. «Completar» le da lo que necesita; «Quitar asignaciones» deja libre
  todo el stock del producto. Con algo asignado el botón dice «Stock repartido».
  Si alguien dice que una cotización sale sin stock habiendo unidades, falta
  asignárselas (estado «Por asignar»).
- «DECLARAR QUIEBRE DE STOCK» (botón arriba): se elige un producto con despacho
  pendiente y, opcionalmente, motivo, fecha estimada de reposición y un
  documento de respaldo. Al declarar, el vendedor de cada cotización afectada
  recibe el aviso «quiebre_stock» en la campana, una ventana flotante y un
  correo (uno por vendedor con todas sus cotizaciones afectadas). El respaldo
  va adjunto al correo y se descarga también desde la campana («Respaldo») y
  la ventana flotante («Descargar»), aunque el vendedor no tenga acceso a
  Gestión de compras. Queda
  en la pestaña «QUIEBRES DE STOCK» (con el respaldo y las cotizaciones
  afectadas) y el producto lleva la etiqueta «Quiebre de stock». Sale solo de
  la lista cuando esas cotizaciones quedan despachadas o ya no piden el producto
  (se lo cambiaron, se canceló o tuvo cierre forzado); también se quita a mano.
  Si la cotización pasa a «En espera» para editarla, el quiebre se mantiene
  (hasta el 30-12-2026 se cerraba solo en ese momento: si falta uno que no se
  despachó, hay que declararlo de nuevo).
  Requiere la migración 20261106_gestion_compras_proveedores_quiebres.
- Corregido: una guía de más de 25 líneas se leía a medias y sus últimos
  productos figuraban sin despachar; ahora se leen todas las líneas.
Cierre forzado (ciclo_cerrado): la cotización deja de tomar stock y no entra en
«Por comprar»; queda con estado «Cierre forzado» (filtro Todas / Cierre
forzado) con lo que quedó sin despachar y el monto con que se cerró. Orden por
defecto: adjudicación más antigua primero (el mismo en que se reparte el stock).
SELECCIÓN, PDF Y TICKET (desde el 3-12-2026): las filas de productos tienen casilla.
«PDF de productos» genera un documento con el detalle de los productos
marcados y su cantidad, SIN precios ni costos. En la pestaña «Cotizaciones»,
cada cotización tiene «Ticket de postventa»: abre la nueva solicitud de
postventa con cliente, cotización y productos ya cargados;
quien tiene «gestion_compras» puede levantarlo aunque no tenga «postventa».

### Recepción de stock (/recepcion-stock) — nov 2026
Admin y quien tenga «Recepción de stock» (recepcion_stock) en su perfil. Es la
«Recepción de stock» de BSALE hecha desde la plataforma: sirve para CARGAR
STOCK. Se elige la sucursal que recibe, con qué documento llegó la mercadería
—GUÍA de despacho, FACTURA, DESPACHO INTERNO o SIN DOCUMENTO— y su número, la
fecha del documento, proveedor y nota opcionales, y los productos (se buscan
por SKU, SKU Marca o nombre) con su LOTE y FECHA DE VENCIMIENTO (obligatorios y van
juntos; un producto que llega en varios lotes va en varias líneas, botón «+»
de la fila), cantidad y costo neto unitario. Bsale no recibe lotes por API:
quedan en la plataforma (tablas inventario_lotes e inventario_lote_salidas,
migración 20261109_lotes_vencimiento) y las guías los ofrecen. Dos pasos: «Simular»
(muestra lo que se enviará a Bsale y cómo queda el stock; no escribe; avisa si
la sucursal no está asociada a Bsale, si un SKU no está en Bsale o si ya hay
una recepción con ese documento) y «Registrar recepción» (solo con una
simulación vigente y sin problemas): crea la recepción en Bsale y suma las
unidades al inventario de la sucursal, como entrada del libro. Si Bsale la
rechaza, el inventario no se toca. Bandeja con una fila por recepción y su
detalle, filtros, tarjetas del mes y Excel. Para mover stock entre sucursales
propias se sigue usando Inventario → Traslados. Requiere la migración
20261106_recepciones_stock. (Es distinto de la pestaña «Recepción» del portal
del cliente, que carga el inventario propio de la clínica.)
FILTRO POR FECHAS (desde el 30-12-2026): «Recibidas entre», Desde y Hasta (ambos
incluidos), sobre el día en que se registró la recepción (no la fecha del
documento). Se combina con el texto y el tipo de documento, y el Excel baja lo
filtrado. Las tarjetas siguen mostrando el mes en curso.
COSTO MAYOR AL DEL PRODUCTO (17-11-2026): si el costo neto de una línea es
mayor que el costo que el producto tiene en el catálogo, la simulación lo avisa
(con el alza en %) y, al registrar, el costo del producto NO cambia: queda por
confirmar en Productos → Actualización de precios → «Costos por confirmar»
(definitiva o momentánea) y llega un aviso a la campana de los administradores
y de quienes tienen actualizar_precios + ver_costos.
EDITAR FILAS (desde el 3-12-2026): en «Nueva recepción» el botón ⇄ de cada fila
cambia el producto sin perder cantidad, lote, vencimiento ni costo. En una
recepción YA registrada, el lápiz de cada fila corrige lote, vencimiento y
costo (la cantidad no); queda «corregida por…» con el antes y el después. No
se puede cambiar el lote si ya se despacharon unidades de él. No cambia Bsale
ni el costo del producto en el catálogo. Requiere la migración
20261203_recepcion_ediciones.sql.
PESTAÑA «CASAS DENTALES» (desde el 3-12-2026): resumen de a qué casas dentales
(proveedores) se les compra más según las recepciones: período, total
comprado, unidades, cantidad de casas, casa principal, ranking «Dónde se
compra más», compras por mes y «Productos más comprados».
La pestaña «Otras casas dentales» (compras a otras casas que los clientes
registran en su portal) pasó a llamarse «Portal Clientes».

### Actualización de precios (/productos/actualizacion-precios) — nov 2026
Desde el 17-11-2026 es una SECCIÓN DE PRODUCTOS (pestaña «Actualización de
precios» arriba del catálogo y submenú de Productos; /actualizacion-precios
redirige) y es el único lugar donde se cambian el costo y los precios de un
producto del catálogo. Trae TODO el catálogo, también los productos sin SKU
(transitorios), que se cambian aquí pero no van al Sheet.
COSTO 1 Y COSTO 2 (desde el 22-12-2026): cada producto tiene dos costos netos.
El Costo 1 es el de la lista de precios 1; el Costo 2, el de la lista 2 y
también el de la lista 3 (que sale de la lista 2). El Costo 2 es A PEDIDO
(30-12-2026): la lista 1 usa siempre el Costo 1; las listas 2 y 3 usan el
Costo 1 (y lo siguen si cambia) mientras no se habilite el Costo 2, y el
Costo 2 una vez habilitado. Se habilita con el botón «Agregar Costo 2» y se
deshace con «Quitar»; vacío o 0 = no habilitado.
El margen se calcula con el costo de la lista que se usa: en la cotización según
su tipo de compra (al cambiarlo, el costo de las líneas pasa al de la lista
nueva, salvo los escritos a mano), en las campañas de margen y en «Productos y
margen» según la lista, y en los paneles cuando la línea no tiene costo
guardado. El botón «Agregar Costo 2» está al crear un producto, al editar uno
que todavía se está definiendo y en la grilla de Actualización de precios (en la
ficha de un producto del catálogo, el botón lleva a esa grilla). También se
carga con la columna «Costo 2» de la carga masiva; el ajuste masivo solo cambia
el de los productos que ya lo tienen. El Google Sheet tiene una sola columna de
costo y recibe solo el Costo 1. Inventario, compras y venta directa usan el
Costo 1. Requiere las migraciones 20261222_productos_costo2 y
20261230_productos_costo2_a_pedido.
Novedades del 17-11:
· FILTRO POR MARCA (con cuántos productos tiene cada una) y «Sin SKU» en
  «Mostrar»; la lista 3 también se escribe en la grilla.
· «AJUSTE MASIVO»: aplica un cambio a todos los productos del filtro actual
  (una marca, una categoría, una búsqueda): subir o bajar un % el costo y/o las
  listas (la lista 3 solo donde tiene precio fijo), o fijar el margen sobre el
  costo (precio = costo ÷ (1 − margen)), redondeando a $1, $10, $50 o $100. El
  ajuste queda ESCRITO en la grilla sin guardar; después se simula y se guarda.
  Con muchos productos la simulación y el guardado van por tandas de 80 con el
  avance a la vista (hasta 1.500 por vez).
· Pestaña «COSTOS POR CONFIRMAR» (solo con ver_costos): productos cuya ÚLTIMA
  recepción de stock llegó con un costo neto mayor al que tienen. Muestra costo
  actual, costo recibido, alza en % y la recepción. «Definitiva» deja el costo
  del producto en el de la recepción (queda en el historial y sigue al Sheet);
  «Momentánea» mantiene el costo y cierra la alerta; ambas piden confirmar y
  muestran cómo queda el margen de cada lista. Si después llega otra recepción
  más cara, vuelve a aparecer. Guardar «momentánea» requiere la migración
  20261117_recepcion_costo_decision. Desde el 22-12-2026 la alerta sale si la
  recepción supera el Costo 1 o el Costo 2, y en la «Definitiva» se elige cuál
  cambia (vienen marcados los superados).
Admin y quien tenga «Actualización de precios» (actualizar_precios) en su
perfil; la columna de costo solo con admin o «Ver el costo de los productos»
(ver_costos). Desde nov 2026 los precios se mantienen EN LA PLATAFORMA y la
plataforma los escribe en el GOOGLE SHEET «Lista de Precios», que queda solo
para consultar (ya no se edita a mano). Cada cambio de costo o de lista —desde
esta pantalla, al editar un producto, en una carga masiva o al deshacer una
carga— se envía solo al Sheet a los pocos segundos: a la fila del producto
(por SKU) en la pestaña de su categoría y a «Consolidado_auto». La plataforma
guarda NETO; en el Sheet las listas van CON IVA (neto × 1,19) y el costo en
neto. Solo se escriben las celdas de costo y de las listas: fórmulas de margen,
stock y medidas no se tocan. Cada envío queda anotado en la pestaña «Cambios de
precio» del Sheet. LISTA 3: en la plataforma casi siempre se calcula (lista 2 ×
1,08); al cambiar la lista 2, la lista 3 del Sheet la sigue si esa fila ya
tenía lista 3.
Pestaña «Precios»: grilla de productos con SKU; se escribe el precio nuevo
(neto) en costo, lista 1 o lista 2 (la celda cambiada queda en ámbar con el
valor anterior debajo); filtros por texto, categoría y «Mostrar». Con cambios,
una barra fija abajo ofrece Descartar, «Simular» (muestra antes → después y en
qué pestaña y fila del Sheet queda; no guarda) y «Guardar y enviar al Sheet»
(solo con la simulación de esos mismos cambios; hasta 80 productos por vez).
Guardar equivale a editar el producto: actualiza Bsale, queda en el historial
del producto y avisa en la campana.
Pestaña «Google Sheet»: estado de la conexión y la cuenta de servicio con la
que escribe la plataforma (debe estar como EDITOR en el Sheet; el resto de las
personas conviene dejarlas como lectoras, eso se maneja en «Compartir» del
Sheet), cambios por enviar o con error y «Enviar la cola ahora». Si Google
falla se reintenta solo cada 5 minutos, hasta 8 veces. «NIVELAR»: compara todos
los productos con SKU contra el Sheet y escribe en el Sheet los precios
distintos; sirve la primera vez y cuando alguien escribió a mano en el Sheet.
Se eligen los precios (lista 3 viene desmarcada) y si se agregan al Sheet los
productos activos que no están; «Simular» muestra las diferencias (Excel) y
«Enviar al Sheet» solo se habilita con esa simulación. Nivelar no cambia nada
en la plataforma, no borra precios del Sheet ni toca fórmulas.
Pestaña «Historial»: últimos 300 cambios de precio con su estado en el Sheet:
En el Sheet, Por enviar, Enviando, Con error (motivo e intento), No corresponde
(el SKU no está en el Sheet y el producto está inactivo, o su pestaña cambió de
estructura) y Anterior al envío. Un producto nuevo llega al Sheet con su primer
cambio de precio o con Nivelar. Si una pestaña del Sheet cambió sus encabezados
(ej.: la columna H ya no dice «Costo») no se escribe y la pantalla lo avisa.
Requiere la migración 20261112_precios_sheet, la variable
GOOGLE_SERVICE_ACCOUNT_JSON y la API de Google Sheets habilitada.
En la ventana del alza «Definitiva», bajo cada precio neto (Lista 1 y Lista 2)
se muestra el bruto con IVA (desde el 3-12-2026).

### Movimiento diario de productos (/movimiento-productos) — nov 2026
Admin y quien tenga «Gestión de compras». Qué productos SALIERON cada día y
cuántas unidades, según la creación de las guías de despacho: lee de Bsale las
guías electrónicas emitidas en el período (por su fecha), estén o no
registradas en una cotización; las anuladas se muestran pero no cuentan. Vista
«Por día» (guías, productos distintos, unidades y neto; al desplegar, los
productos del día con sus guías y las guías con cliente, PDF y cotización) y
«Por producto» (unidades, días con salida, guías y neto del período). Filtros
por fechas (sin fechas, los últimos 7 días; hasta 62 por consulta) y búsqueda;
Excel con el período.

### Campañas de margen (/campanas-margen)
Es el ÚNICO módulo de campañas (desde nov 2026): el módulo «Campañas» (precio
fijo por SKU, /campanas) y el de «Ofertas del Portal» (/ofertas-portal) se
ELIMINARON; sus rutas antiguas llevan aquí. Ningún precio fijo de campaña se
aplica ya al cotizar.
Solo productos CON SKU (oct 2026): un transitorio no entra, tampoco al cotizar.
Campaña por MARCA, CATEGORÍA y/o lista de SKUs, con vigencia. En vez de fijar
un precio por SKU, aplica un % de DESCUENTO sobre el precio de lista: mientras
está vigente, el precio de esos productos es precio de lista × (1 − descuento).
Ej.: 10 % sobre $10.000 → $9.000. No reescribe el catálogo: al terminar vuelve
solo el precio de lista.
DÓNDE APLICA (canal), se elige al crearla:
- «Plataforma Amsodent»: se aplica al cotizar en la plataforma, sobre la lista
  de precios elegida (1, 2 o 3).
- «Portal del cliente»: es una OFERTA del portal. El cliente la ve en la
  pestaña «Ofertas» de su portal con el precio normal tachado, el de oferta,
  cuánto ahorra y hasta cuándo rige. El descuento va sobre el precio del
  cliente del portal (lista 2 y, si el producto no tiene, lista 1).
- «Plataforma y portal»: rige en los dos.
En el listado cada campaña lleva la etiqueta de su canal.
LÍMITE DE UNIDADES POR PRODUCTO (desde el 8-12-2026): el cupo es de CADA
producto: cada uno tiene el descuento hasta venderse esa cantidad de él; el que
llega al límite deja de tenerlo (plataforma y portal) y los demás siguen hasta
la fecha de término. El listado muestra unidades vendidas, «máx. N por
producto» y cuántos productos completaron su cupo. Al elegir marcas, el
selector de categorías muestra solo las categorías de esas marcas.
HASTA EL 7-12-2026 el límite era de la campaña entera: terminaba al venderse
esa cantidad de unidades o al llegar su fecha de término, lo que pase primero.
Cada venta suma al contador: se cuentan las unidades de las líneas de
cotizaciones ADJUDICADAS que se vendieron con el precio de la campaña (también
las que vienen de un pedido del portal con oferta). Al completar el cupo queda
«Agotada» y deja de aplicar en la plataforma y en el portal; si una venta se
revierte, el contador baja solo. El listado muestra «vendidas / cupo».
Al crearla se ve una simulación: a cuántos productos alcanza y con qué margen
queda cada uno; avisa los que quedan bajo su costo o con menos de 20 %. Todos
vienen marcados y se pueden desmarcar los que no entran.
Pestaña «Productos y margen»: catálogo completo con filtros (texto, marcas,
categorías, lista, en campaña, margen) y KPIs del filtro: margen promedio a
precio de lista y con campañas vigentes, cuántos bajo 20 % y sin costo.
Descuento masivo (admin): % sobre la lista de los filtrados, «Simular» (margen
antes/después) y «Crear campaña» (abre la campaña armada por marca/categoría o
por los SKUs filtrados para ponerle nombre y fechas). Marcas, categorías o SKUs
vacíos = todos; con más de un filtro, el producto debe cumplirlos todos. Los
SKUs se pegan como texto (coma, espacio o salto de línea) y la pantalla avisa
cuáles no están en el catálogo. Productos sin precio quedan fuera.
Al cotizar: campaña de margen → precio de lista. Si dos campañas alcanzan al
mismo producto en la misma lista, en la plataforma manda la más nueva; en el
portal, la de mayor descuento. Si tras el descuento queda margen bajo 20 %, la
cotización queda "Pendiente Aprobación". Se puede pausar y reanudar.
En el portal el precio de oferta lo valida el servidor al recibir el pedido (si
la campaña venció, se pausó o se agotó, la línea vuelve al precio normal), se
ve en Pedidos del Portal con la marca "Oferta", y la cotización que se crea
desde el pedido nace con ese precio, la observación "Oferta especial" y ligada
a la campaña para sumar a su cupo.
La ve quien tiene el módulo de campañas; crear, cambiar, pausar y eliminar es
solo admin. Requiere la migración 20261105_campanas_unificadas para el canal y
el cupo (sin ella solo existen campañas de la plataforma sin cupo).
PRODUCTOS Y MARGEN (desde el 3-12-2026): los encabezados «Producto», «Margen» y
«Margen hoy» ordenan con un clic (el primero, de mayor a menor). Cada fila
tiene casilla (hasta 200 productos); con filas marcadas aparece «Editar
precios»: ventana con Lista 1 y Lista 2 en neto, el bruto y el margen
resultante debajo, y «Ajustar todos %». Simular → Guardar precios (cambia la
plataforma, Bsale y la planilla de precios). Requiere el permiso
«actualizar_precios» o ser admin.
OFERTAS DEL PORTAL (desde el 8-12-2026): la pestaña «Ofertas» del portal agrupa
los productos por marca (fila de marcas para filtrar) y tiene buscador por
nombre, SKU, marca o categoría. Muestra también los productos en oferta SIN
stock, marcados «A pedido» (primero los con stock). Del 3 al 7-12 se ocultaban
los sin stock: por eso la campaña de American Burrs (todos sus productos con
stock 0) no se veía.

## MÓDULOS — GRUPO POST-VENTA

### Trazabilidad (/trazabilidad)
«Pagada» / «Pago pendiente» de cada factura (desde el 22-12-2026) sale de la
misma cuenta que Seguimiento de Pagos (facturado − NC − multas − pagos,
contando la comisión de la tarjeta): las dos pantallas muestran lo mismo.
Vigila el ciclo documental de cada adjudicada: OC → guías → factura. SLA de 3
días hábiles para despachar desde la OC (con feriados chilenos). Muestra
"Pendiente por Despachar" (OC − guías), tracking del envío, subida de
documentos desde la misma fila (con lectura automática por DamarIA), y cierre
forzado de ciclos con saldo (exige monto, MOTIVO y archivo de respaldo;
reversible). El ícono de paquete junto a cada guía consulta la guía
electrónica en BSALE: lista los productos despachados (SKU, cantidad, precio)
y cruza las referencias de la guía contra el N° de la OC de la cotización. El
ícono de camión junto a cada OC busca en Bsale TODAS las guías que la
referencian (incluidas las no registradas en el sistema) y muestra el monto
despachado y CUÁNTO FALTA POR DESPACHAR = monto OC − despachado según Bsale.
RECEPCIÓN CONFORME (desde el 03-12-2026): en las guías con transporte "Despacho
interno" (reparto propio de Amsodent, correlativo AMSO) la columna "Guía
Despacho" trae, bajo el N° de la guía, el botón "Recepción conforme" (en la
vista de cliente particular va en "Tracking Envío"). Sirve para subir el documento con
que el cliente firma que recibió el despacho: PDF o foto (hasta 15 MB), con la
fecha de recepción y, opcional, quién recibió. Una vez cargada se ve en verde:
un clic la abre y el basurero la elimina (para reemplazarla se elimina y se
sube de nuevo). Las guías enviadas por courier (Starken, Blue Express, otro) NO
muestran el botón: si una guía de reparto propio no lo tiene, es porque quedó
registrada con otro transporte. La recepción conforme también aparece en los documentos de la
cotización y en la hoja Documentos del reporte de Trazabilidad. Quien tiene
Trazabilidad solo de lectura (vendedores) la ve pero no la sube ni la borra.
SI BSALE NO RESPONDE AL EMITIR (desde el 02-12-2026): el intento queda "sin
confirmar" (no se sabe si el documento salió) y aparece "El intento anterior
quedó sin confirmar". No hay que pedir que lo destraben: se espera unos 3
minutos y se vuelve a emitir; el sistema revisa solo en Bsale. Si el documento
no se emitió, emite normalmente. Si sí se había emitido, no emite otro y dice
con qué número quedó, para subirlo a la cotización en Trazabilidad. Vale para
guías, facturas y boletas; en notas de crédito y débito hay que revisar en
Bsale a mano.

EMITIR FACTURA EN BSALE (administración, contabilidad y jefe_ventas_especial).
Hay dos entradas a lo mismo: el módulo FACTURACIÓN (/facturacion, menú
Post-venta) y, en Trazabilidad, el botón "Emitir factura" de cada guía sin
factura. El módulo tiene tres pestañas: POR DESPACHAR (órdenes de compra de
cotizaciones adjudicadas y abiertas; "Emitir guía" arma la guía de despacho
con los productos de la cotización, descontando lo que ya se despachó según
las guías que hay en Bsale para esa orden, se elige cuánto va en esta entrega,
dirección y tipo de traslado; Bsale descuenta el stock y la guía queda en
Trazabilidad; "Registrar orden en Bsale" deja la orden del cliente como NOTA
DE VENTA en Bsale, sin SII ni stock, y las guías salen enlazadas a ella), POR
FACTURAR (guías sin factura, las más antiguas primero) y EMITIDAS (historial de
facturas, guías y órdenes). Arriba, "Nueva guía" y "Nueva factura" arman un
documento LIBRE, sin orden de compra: cliente por RUT (si no está en Bsale se
crea; giro obligatorio), productos del catálogo con cantidad y precio neto,
(LOTES, nov 2026: en la guía desde la OC, la guía libre y la de la venta
directa, cada producto con lotes registrados en Recepción de stock muestra el
listbox «Lote» —sus lotes con unidades disponibles, del que vence primero—
para elegir uno o más; con varios, las unidades se reparten por vencimiento y
se pueden corregir. El lote y el vencimiento salen escritos en la línea del
producto en la guía de Bsale. Es opcional; anular la guía devuelve las
unidades a sus lotes.)
despacho (guía) o forma de pago (factura), referencia opcional a OC o guía, y
la cotización donde debe quedar registrado (si no se indica, queda solo en
Bsale y en Emitidas). Referencias a la orden de compra: en GUÍAS el N° de OC
va como FOLIO y, en ENTIDAD PÚBLICA, también como RAZÓN (desde 19-10-2026; en
cliente particular la RAZÓN es el ID de la cotización; antes iba al revés); en notas de venta la cotización va como FOLIO y el N° de OC como
RAZÓN; en facturas el N°
de OC va en el folio (Mercado Público cruza la factura con la OC por ese campo)
y también en la razón; la fila de la GUÍA en una factura lleva el N° de la
guía como folio y el N° de OC como razón. VENTA DIRECTA (botón arriba y
pestaña propia): boleta o factura al instante, sin cotización previa. Boleta:
cliente opcional (sin RUT = consumidor final). Factura: RUT y giro. Pagada al
emitir (efectivo, transferencia, tarjeta, Webpay) o, solo factura, a crédito
con plazo (un cliente bloqueado por mora no puede a crédito). Al emitir se
crea sola la cotización particular ADJUDICADA con esos productos, con la
boleta/factura registrada y, si se pagó, su comprobante de pago; a crédito
queda por cobrar en Seguimiento de Pagos. VISTA PREVIA: al simular, el
documento se ve con su formato (emisor AMSODENT MEDICAL SPA, recuadro del SII,
receptor, referencias con folio y razón, detalle y totales); folio y timbre
los asigna el SII al emitir. ANULAR DOCUMENTO (botón arriba o «Anular» en cada
factura/boleta de Emitidas): anula una factura o boleta COMPLETA con nota de
crédito en Bsale; se busca por tipo y N° (también las hechas a mano en Bsale),
se escribe el motivo y se elige qué pasa con el dinero (rebajar la deuda,
devolver el dinero o sin movimiento); simular y después emitir. Bsale
reingresa el stock. Si está en una cotización, la nota de crédito queda ahí
colgada de la factura y Seguimiento de Pagos la descuenta. No se anula dos
veces. Anulada completa la de un cliente PARTICULAR con la cotización
Adjudicada, pregunta «¿La cotización sigue aprobada?»: Sí = sigue Adjudicada;
No = pasa a Cancelada. ANULAR GUÍA (oct 2026; botón arriba, «Anular guía» en Emitidas o el
ícono junto a la guía en los documentos de la cotización): anula la guía en
Bsale; simular y anular con confirmación, motivo opcional anotado en la guía.
No se anula una ya anulada ni una facturada (primero NC a la factura); avisa
si una boleta/factura de la cotización está ligada (venta directa). Muestra el
stock antes y después; la guía queda «Anulada en Bsale» y deja de contar como
despachada. La usan quienes emiten facturas. COMPROBANTE AL EMITIR: con la factura o boleta emitida y registrada
aparece "Agregar N° de comprobante de pago" (N°, fecha, monto con IVA, medio);
queda como pago de ese documento y, si cubre el total, lo deja pagado.
COMENTARIO INTERNO DEL DOCUMENTO (desde 19-11-2026): apenas se emite una guía,
factura o boleta, la ventana de emisión muestra «Comentario interno» para dejar
una nota general del documento (ej. «el cliente retira el viernes», «se
despacha en dos partes»). Se guarda al salir del campo o con «Guardar
comentario», con quién lo escribió y cuándo. SOLO VIVE EN LA PLATAFORMA: no se
envía a Bsale, no sale en el PDF ni en el correo al cliente. Después se lee o
se edita con el ícono de globo junto al N° del documento: en Trazabilidad (guía
y factura de cada ciclo, y pestaña Facturas), en Emitidas de Facturación y en
Venta directa. El globo se ve amarillo si el documento ya tiene comentario y al
pasar el mouse muestra el texto; «Borrar comentario» lo quita. Desde el
02-12-2026 lo puede escribir, editar y borrar CUALQUIERA que vea Trazabilidad,
también quien la tiene solo de lectura (rol ventas): ese solo lectura sigue
valiendo para subir o eliminar documentos, cambiar el estado de entrega y
cerrar ciclos, no para los comentarios. El reporte
de Trazabilidad lo trae en la hoja Documentos, columna «Comentario Interno», y
cada cambio queda en el historial de acciones de la cotización. No confundir
con la «Observación» de la guía (esa sí va a Bsale como atributo del documento)
ni con la observación de Saldo OC de Despachos.
EMITIR BOLETA / FACTURA en Trazabilidad: en un cliente particular con la
factura pendiente, arma la boleta o factura con el cliente y los productos de
la cotización y la registra ahí (ítems sin SKU se avisan: no van en Bsale).
GUÍA DESDE LA COTIZACIÓN: en el Detalle de una cotización ADJUDICADA, el botón
"Emitir guía de despacho" (sección Documentos) lo puede usar CUALQUIER usuario
(desde 2026-10-15; facturas y boletas siguen siendo de quien emite en Bsale):
con una OC sale de ella; con
varias pregunta de cuál; sin OC (particular) se arma con los productos de la
cotización. Empresa de transporte y N° de seguimiento son opcionales: si no se
tienen, la guía muestra "+ N° de seguimiento" para agregarlo después (despacho
interno no: lleva su correlativo AMSO). AVISO DE GUÍAS SIN SEGUIMIENTO: al
vendedor de la cotización (o a quien emitió la guía en Bsale) le aparece una
ventana con sus guías de los últimos 60 días sin N° de seguimiento, para
completarlas ahí (empresa + N°) o marcar «Lo retiró el cliente»; vuelve cada 5
minutos hasta completarlas, «Recordarme en 2 horas» la pospone. No cuenta
despacho interno, «Retirado en tienda» ni guías anuladas en Bsale.
OBSERVACIÓN DE LA GUÍA: la
observación de cada producto de la cotización se propone en el campo
«Observación» (atributo adicional) de la guía en Bsale; editable antes de
simular, hasta 250 caracteres (sirve también para instrucciones de entrega).
NOTAS DE CRÉDITO: cuatro modos — anular completa; anular líneas o cantidades
(casilla por línea o cuántas unidades, «Marcar todas»; reingresa ese stock;
marcar todo el documento = anular completa); ajuste de precio (rebaja por
unidad, no mueve stock) y corregir texto (razón social, dirección, giro,
nombre de un producto u otro: «dice / debe decir», el motivo se arma solo con
«DICE … DEBE DECIR …»; nota por $0, sin stock ni dinero, no toca la ficha del
cliente). Varias mientras quede saldo; las de texto no cuentan como anulación. NOTA DE DÉBITO: aumenta lo que el
cliente debe por una factura (intereses, diferencia de precio…), líneas de
texto libre y el motivo en la referencia; queda en la cotización y Seguimiento
de Pagos la suma al saldo. TRAZABILIDAD → pestaña FACTURAS: KPIs que filtran al
hacer clic (guías por facturar y su neto, con más de 7 días, facturado este
mes, por cobrar, pagado este mes, anuladas/con NC); guías por facturar
con «Emitir factura», todas las facturas/boletas con su estado en Bsale y los
botones «N. crédito» / «N. débito», «Nueva factura» y notas por N°. ESTADO EN
BSALE: etiquetas «Anulada en Bsale», «Anulada con NC N°» (sus notas de crédito
suman el total: ya no se cobra), «NC parcial $…», «SII pendiente», «Rechazada
SII» o «No está en Bsale» junto a guías y facturas (Trazabilidad, Pagos,
cotización, Facturación). Cuentan también las NC hechas a mano en Bsale; las que
solo corrigen texto (giro, dirección) no cambian el monto. En la pestaña
Facturas la anulada se ve en gris, con «Anulada» en Pago y sin botones de
notas, y un filtro separa vigentes / anuladas / NC parcial / con nota de débito.
PESTAÑA «NOTAS» DE TRAZABILIDAD (2026-10-22): el repositorio de todas las notas
de crédito y débito, una fila por nota: N°, fecha, a qué factura o boleta
aplica (y si quedó anulada), cotización y cliente, monto con IVA, qué hizo
(anulación total, devolución parcial, ajuste de precio, corrige texto, cargo
adicional) con su motivo, de dónde salió («Cargada a mano» si se registró sin
emitirla desde el sistema, «Solo en Bsale» si se hizo allá y no está en la
cotización, «Sin documento asociado» si no se eligió la factura) y qué pasó
con el dinero (devolución pendiente o devuelta, saldo a favor o aplicado, con
los mismos botones de la pestaña Facturas). Seis KPIs que filtran al hacer
clic (NC y ND de este mes, anulaciones, parciales y ajustes, devolución
pendiente, saldo a favor), filtro por tipo y por mes, buscador por N°, cliente,
cotización o motivo, impresión térmica/carta junto al N° y CSV del filtro.
IMPRIMIR EN CARTA: en la cuenta de Bsale la boleta («BOLETA ELECTRÓNICA T») y
la nota de débito salen en rollo térmico de 80 mm (factura, guía y nota de
crédito ya salen en hoja). El ícono de impresora junto al N° del documento
(Facturación, Venta directa, Trazabilidad → Facturas, documentos de la
cotización) arma el documento en hoja carta con su timbre electrónico y la
resolución del SII, para imprimirlo en formato normal.
CORREO AL CLIENTE: nada se envía solo. Al emitir en Bsale o cargar a mano una
guía, factura o boleta se abre la ventana de correo prellenada (destinatario,
copias, asunto, texto y PDF adjunto) y la persona agrega o quita destinatarios,
edita el texto, suma o saca adjuntos y presiona Enviar; sale desde su casilla
si la conectó. Si la cierra sin enviar, vuelve como recordatorio (se puede
posponer). La simulación dice a quién irá. Factura de Mercado Público (no
particular): la envía quien la emite o la carga (Ruth): la ventana de correo y
el recordatorio le aparecen a esa persona, no al vendedor; copia solo a Ruth
(admin@), nunca al vendedor de la cotización.
AVISO DE LA GUÍA SOLO LA PRIMERA VEZ (desde el 19-11-2026): la ventana «Guía
de despacho por enviar» se levanta cuando la guía se genera por primera vez.
Si la guía se REEMPLAZA (se elimina y se vuelve a cargar, o se sube otra vez
el mismo folio, como el PDF firmado de un despacho interno) no vuelve a
aparecer: la pantalla avisa que reemplaza a una guía que ya tuvo su aviso. Se
reconoce por el N° de guía dentro de la misma cotización (sin número: una guía
eliminada de la misma orden de compra). Si el aviso original seguía pospuesto,
queda apuntando al archivo nuevo. Una guía con otro folio sí avisa.
VENTA DIRECTA: pagada al emitir pide el N° de comprobante (salvo efectivo) y
queda en la pestaña «Venta directa» con su cotización. CLIENTE NUEVO EN BSALE:
si el RUT no está, una ventana pide los datos que Bsale exige y lo crea
(«Simular» / «Crear en Bsale»). FICHAS TÉCNICAS EN ZIP: en la cotización
(todas las de sus productos) y en Productos (las filtradas con ficha completa). Las GUÍAS se anulan en Bsale (no hay forma documentada por la API). Una factura libre sin guía descuenta stock en Bsale; si
referencia una guía, no. Un producto sin SKU o cuyo SKU no está en Bsale no
puede ir en ningún documento. El borrador de factura abre
un borrador armado desde la guía que ya existe en Bsale: mismo cliente, mismos
productos y precios, con referencia a la orden de compra y a la guía. Se elige
fecha de emisión, plazo de vencimiento y forma de pago (y se puede corregir el
N° de orden de compra), se marca la casilla de confirmación y se emite: la
factura electrónica va al SII, su PDF queda guardado y aparece registrada en la
cotización, enlazada a su guía. No vuelve a descontar stock. Antes de simular
se pueden editar las líneas: menos cantidad (nunca más que la guía),
observación, quitarlas, agregar productos del catálogo, cambiar el precio
neto y cambiar el SKU (lápiz junto al SKU: otro producto del catálogo o un SKU
que solo exista en Bsale, que el buscador consulta ahí mismo y muestra como
«solo en Bsale»; sirve al refacturar tras una nota de crédito cuando la guía
traía el producto equivocado); una línea de la guía con otro precio o SKU va
como glosa (texto
con SKU y nombre, sin producto de Bsale) y tampoco mueve stock, mientras que
una línea copiada tras una nota de crédito sale con el producto nuevo y es ese
el que rebaja o reserva stock. Las líneas de una guía
que no es de venta (p. ej. «Otros traslados no venta», usada para reponer un
producto mal enviado) también van como glosa, porque Bsale no deja enlazarlas
(respondía «Invalid quantity»); la factura igual referencia esa guía. Cuando la
factura se despacha (guía que se vuelve a facturar después de una nota de
crédito, o productos agregados), la simulación revisa el stock en Bsale y se
detiene si no alcanza, aunque el producto permita stock negativo: Bsale igual la
rechazaría («insufficient stock»). Se ajusta el stock en Bsale (si la nota de
crédito había devuelto esas unidades: conteo físico + lo que rebaja la factura)
y se vuelve a simular. Solo se puede
facturar desde una guía emitida en Bsale; una guía ya facturada (en el sistema
o en Bsale) queda bloqueada, y también si la guía de Bsale es de OTRO cliente
(el número de guía está mal digitado en Trazabilidad: se corrige ahí). El
número de guía es el que encabeza el campo; se puede dejar una nota después
("709 - 2da entrega"). Una factura emitida solo se anula con nota de
crédito, que se hace en Bsale. Todos los borradores (factura, guía, orden) van
en DOS PASOS obligatorios: 1) "Simular" muestra el documento como quedaría
—cliente, productos, totales, referencias, despacho— sin emitir ni guardar nada
(el JSON técnico queda plegado); 2) solo con esa simulación a la vista aparece
"Emitir … oficial", que emite de verdad y se habilita al marcar la casilla de
confirmación. Si se cambia un dato después de simular, hay que simular de
nuevo. Nada se emite solo: siempre es ese botón. VENDEDOR EN BSALE (oct 2026):
factura, boleta, nota de débito y orden salen con el vendedor de la cotización
(sin cotización, quien emite); la GUÍA, con quien la emite en la plataforma.
Se busca por correo o nombre entre los usuarios de Bsale; la simulación lo
muestra o avisa si no tiene usuario activo (queda el vendedor por defecto de
Bsale), y al emitir se avisa si Bsale no lo tomó. Las notas de crédito quedan
con el vendedor por defecto.

### Seguimiento de Pagos (/seguimiento-pagos)
DOS PESTAÑAS: "Cliente particular" y "Entidad pública". Cada una muestra sus
facturas, sus KPIs y su propio flujo de pago (la pestaña elegida se recuerda).
ORDEN: primero las que faltan por pagar, al final las pagadas. OJO en la
columna Estado (solo pagadas): abre los comprobantes de esa factura (tipo, N°,
fecha, monto bruto, medio) con su archivo. Una factura cuyos pagos cargados
suman el total cuenta como PAGADA aunque nadie la haya marcado; el sistema la
marca sola al registrar el pago que la completa.
El semáforo de cobro: 8 KPIs clickeables (total, pagadas, en plazo, por vencer,
vencidas, factoring —en la pestaña de particulares, "En cuotas"—, notas de
crédito, cierre forzado) que abren el detalle de sus filas. Vencimiento =
fecha factura + plazo de la condición de venta.
PAGO DEL CLIENTE PARTICULAR: el botón "Registrar pago" de la fila (o
"Seguimiento") abre la ventana de seguimiento del pago. Ahí se elige la FORMA
DE PAGO: transferencia, Transbank, Getnet o efectivo. Con Transbank o Getnet se
elige "Sin cuotas" o "En cuotas" (de 2 a 12) y el VALOR POR CUOTA (si se deja
vacío, es el total a cobrar dividido en las cuotas); "Guardar forma de pago"
lo deja en la factura. Debajo está el SEGUIMIENTO: una línea con cada cuota —
las pagadas con su fecha, monto, medio, comisión, detalle y comprobante; las
pendientes con su valor—. En la siguiente pendiente, "Ingresar cuota pagada"
(o "Registrar pago" sin cuotas) pide fecha, monto recibido, medio, comisión
del medio (tarjeta), N° de operación, detalle y el comprobante (imagen o PDF;
obligatorio en transferencia, opcional en el resto). Cada pago se puede
corregir (lápiz) o eliminar (basurero). Cuando los pagos cubren la factura,
"Validar pago" la deja pagada; mientras falten cuotas el estado es "En cuotas
2/6" y la fila muestra una barra de avance.
PAGO DE ENTIDAD PÚBLICA: Registrar pago (abre una ventana; monto bruto →
guarda neto), forma de pago, días de atraso. Si la forma de pago es FACTORING, la ventana pide además el
margen (en % o en pesos: al escribir uno se calcula el otro, sobre el monto con
IVA de la factura) y el plazo (en días o con la fecha de vencimiento; uno
calcula al otro desde la fecha de pago), ambos obligatorios, y la empresa de
factoring (opcional). Esos datos quedan en el módulo Factoring.
CADA FACTURA LLEVA SU PROPIA CUENTA: saldo por pagar = bruto de esa factura −
sus notas de crédito − sus multas − los pagos de esa factura. Lo que una orden
de compra todavía tiene SIN FACTURAR es otra cifra, aparte: se muestra como
"OC por facturar" y no deja pendiente a ninguna factura ya pagada.
PAGOS CON TARJETA: la forma de pago distingue "Tarjeta · Transbank" y "Tarjeta
· Getnet" (ambos depositan en la misma cuenta). Se puede anotar la COMISIÓN
que descontó el medio (lo recibido es menor que la factura, pero la comisión
no es deuda del cliente: la factura queda saldada) y en cuántas CUOTAS se
pagó (máximo 12); cada depósito se registra como un abono y el estado muestra
"En cuotas 3/6". Dónde se registra: en entidades públicas, en "Registrar
pago"; en clientes particulares, en la ventana de seguimiento del pago (ver
arriba), o en el detalle de la cotización como documento "Pago con tarjeta
(Transbank / Getnet)". Para CORREGIR un pago ya registrado (medio, fecha,
monto recibido, comisión) o las cuotas pactadas: en entidades públicas, botón
"Pagos" de la fila; en clientes particulares, botón "Seguimiento". La columna
"Saldo por pagar" muestra lo que le falta a cada factura (su monto completo si
no tiene pagos, 0 si está pagada). El reporte en Excel (de la pestaña que se
está viendo) trae RUT del cliente, recibido, comisión, cuotas, valor de la
cuota y una hoja aparte "OC por facturar".
Botón "Correo cobro" genera el borrador de cobranza (OC, guía, factura,
despacho) para que el usuario lo envíe desde su propio correo. La mora
acumulada de un cliente bloquea nuevas cotizaciones para ese cliente.
CALENDARIO DE COBRANZA automático (08:00, días HÁBILES respecto del
vencimiento): 3 días antes → correo; al vencer → correo; +5 → correo; +7 →
llamada; +10 → correo; +15 → visita. Cada hito alerta en la campana a los
jefe_ventas_especial y agenda la gestión como actividad pendiente en su
Bitácora; el correo lo envía siempre la persona (nada sale automático).

### Cobranza (/cobranza)
Gestión de lo vencido: Sin gestión → En gestión → Comprometida. Acceso: admin,
contabilidad y jefe_ventas_especial.

### Factoring (/factoring)
Facturas cedidas a factoring: empresa, margen (% y $), plazo. El margen y el
plazo llegan desde Seguimiento de Pagos (se piden al registrar el pago por
factoring); aquí se completa lo que falte. Con empresa, margen y plazo
cargados, la fila queda bloqueada salvo para administración.
MONTO ENTREGADO: lo que paga la empresa de factoring = Monto (con IVA) −
Margen $. Sin margen cargado se muestra «—».
FILTROS: N° de factura, RUT del cliente (con o sin puntos y guion), entidad,
empresa de factoring y plazo. El RUT se ve bajo el nombre del cliente.
SEMÁFORO DEL PLAZO (según la fecha de vencimiento del factoring): verde si
faltan más de 7 días, amarillo si faltan 7 o menos (incluye el día del
vencimiento), rojo si ya venció. Sobre la tabla, los botones "En plazo", "Por
vencer", "Vencidos" y "Sin plazo" muestran cuántas facturas hay en cada color
y filtran la tabla con un clic; lo más urgente queda arriba.
AVISOS AUTOMÁTICOS por campana y correo (desde las 08:00): 7 y 3 días antes del
vencimiento, el mismo día, y 1, 7 y 15 días después. Cada aviso sale una sola
vez por factura; si se corrige la fecha de vencimiento, el calendario parte de
nuevo. Una factura sin fecha de vencimiento no tiene semáforo ni avisos.

## MÓDULOS — GRUPO LOGÍSTICA

### Despachos y Choferes (/despachos-choferes)
Choferes (contacto, patente, credenciales del portal), asignación de viajes,
rutas y estadísticas. KPIs: choferes, por despachar, viajes activos, en ruta.
Acceso: admin y quien tenga «Despachos y Choferes» en su perfil de permisos
(desde el 11-12-2026 el perfil basta; antes la pantalla fallaba sin ser
admin). «Tracking en Vivo» se abre con su propio permiso o con este.
Desde el 8-12-2026: SIN la pestaña «Saldo OC» (el saldo de cada cotización
está en Trazabilidad → «Saldo por consumir»). RETIROS A DEMANDA: «Nuevo
retiro» crea un viaje para ir a buscar algo (qué se retira, dirección, día
opcional, carga); lleva la etiqueta «Retiro». QUITAR DEL LISTADO: el basurero
de cada despacho «Por despachar» y «Quitar todos los “Por despachar”» los
sacan del listado SIN borrar la guía (sigue en la cotización y en Bsale);
«Devolver los quitados» los trae de vuelta. PESTAÑA «RUTAS»: chofer + día →
sus viajes activos (despachos y retiros) como paradas en orden; flechas para
reordenar, «Ordenar por cercanía» (Google; con «Salida desde» es ida y vuelta),
sumar despachos «Por despachar» (se le asignan) o un retiro nuevo; el mapa
dibuja la ruta con km y minutos; «Guardar ruta» deja el orden y el chofer ve
sus viajes numerados («Parada N») en su portal con «Ver mi ruta en el mapa»;
«Abrir en Google Maps» abre la ruta completa. Requiere la migración
20261208_viajes_retiros_rutas.sql.
RETIRO DE PEDIDOS DE COMPRA (desde el 17-12-2026; más de un pedido desde el
18-12-2026): al crear o editar un retiro, primero se elige el proveedor y,
debajo, «Pedidos de compra del proveedor (opcional)» deja marcar uno o más de
sus pedidos numerados de Gestión de compras (nacen al marcar «Pedido
Gestionado» en el Consolidado). Solo se ofrecen los pedidos del proveedor
elegido (sin proveedor, el desplegable dice «Elige primero el proveedor»); al
cambiar de proveedor se sueltan los del anterior. De cada pedido se listan sus
productos con cantidades («Quitar» lo saca del retiro); el título vacío queda
«Retiro · Pedidos N° X y Z · proveedor». El retiro lleva la marca «Pedido N°
X» o «Pedidos N° X y Z» en el listado y en la ruta; el chofer ve los productos
de cada pedido en su portal y salen en «Detalle del pedido» del PDF de la
ruta. Un pedido puede tener más de un retiro (se avisa). Si un pedido se
deshace en Gestión de compras, el retiro conserva su número.
Requiere la migración 20261218_viajes_pedido_compra.sql.

### Tracking en Vivo (/tracking-choferes)
Mapa en tiempo real con la posición de los choferes y el estado del viaje.

### Fletes (/costeo-fletes)
Costeo real del flete de las adjudicadas: agrupa OC → guías → N° de
seguimiento, cruza los archivos de cobro de Starken y Blue Express por N° de
seguimiento, y compara flete estimado vs cobro real (diferencia y desviación).
Subsecciones "Sin match" (vincular manualmente) y "Análisis" (costeos
cerrados). Incluye el mantenedor de tarifas que alimenta la calculadora de
flete al cotizar.

## MÓDULOS — PORTAL DEL CLIENTE

### Monitoreo Stock Clientes (/monitoreo-stock)
Vista interna del stock que declaran los clientes en su portal, con umbrales
Bajo y Crítico (semáforo) y correos de alerta por cliente.
INVENTARIO DEL CLIENTE (oct 2026, en su portal): la pestaña «Inventario»
registra lo que ENTRA, cada ingreso como un lote con su costo (un producto
puede tener varios costos). En «Gestión de Stock» el stock solo BAJA, sale del
lote más antiguo y el precio unitario no se edita (costo promedio ponderado de
lo que queda). Productos nuevos y carga masiva van en Inventario; últimos 5
movimientos por producto. Editan admin y asistente de la cuenta; stock bajo y
crítico, solo el admin. SOLICITAR REUNIÓN: el cliente elige motivo (o «Otros»
y lo escribe); le llega a Lisbeth (campana + correo) y el aviso abre la
Bitácora con la reunión prellenada.

### Acceso Portal Clientes (/portal-accesos)
MÓDULOS POR CLIENTE: el botón "Módulos" de cada cliente enciende o apaga las
secciones de su portal (Gestión de Stock, Mis cotizaciones, Ofertas, Showroom,
Explorador de precios, Actividad, Facturas), p. ej. Showroom sí y Ofertas no. Resumen
siempre está; Usuarios depende del rol. Mis cotizaciones queda encendida
mientras el cliente pueda pedir desde otra sección. Sin Explorador, el carrito
sigue como "Mi pedido". El servidor lo exige: una sección apagada no entrega
sus datos y, sin Ofertas, los pedidos van a precio normal.
Credenciales del portal de stock: crear, renovar, revocar; y pestaña de
recuperaciones de contraseña.
SOLICITUDES DE ACCESO (22-12-2026): el ingreso del portal (/portal-cliente)
tiene el enlace «Solicitar acceso», que abre el formulario
/portal-cliente/solicitar-acceso: datos de la empresa (RUT, razón social, tipo,
giro, dirección, sucursales), contacto, si ya compra en Amsodent, compra mensual
y para qué quiere el portal. Llega a la pestaña «Solicitudes y demos» y a la
campana de los administradores. Cada solicitud muestra si el RUT ya está en
Clientes, si ya tiene acceso y si el correo no es el registrado del cliente.
RUT que ya es cliente → «Habilitar acceso» (la solicitud queda aprobada). RUT
que no está → «Crear cliente» (ficha con los datos puestos) y después volver a
habilitar. «Rechazar» la cierra con un motivo interno, sin avisar a la persona.
El formulario nunca crea una cuenta por sí solo. «Enlace de acceso» copia su
dirección para enviársela a un cliente. Requiere la migración
20261222_portal_solicitudes_acceso.
DEMOS (29-12-2026): el ingreso del portal tiene el botón «Solicitar demo gratis»,
que abre /portal-cliente/solicitar-demo, un formulario más corto (RUT, razón
social, tipo, región, comuna, contacto, qué le gustaría ver y mensaje). Llega a
la misma pestaña «Solicitudes y demos» con la etiqueta «Demo» y avisa en la
campana de los administradores. Además se reenvía por correo a
jer.consorcio@gmail.com y lriquelme@amsodentmedical.cl con todos los datos;
responder ese correo le escribe a quien pidió la demo. A la persona no se le
envía ningún correo automático. Se contacta a la persona y se
usa «Marcar atendida»; desde la misma fila también se crea el cliente o se
habilita su acceso. El filtro «Solo demos» las separa y «Enlace de demo» copia
la dirección del formulario. Requiere la migración
20261229_portal_solicitudes_demo.
INICIO DE SESIÓN (nov 2026): la columna «Inicio de sesión» dice si el cliente
ya entró a su cuenta desde que se le habilitó («Inició sesión», con su último
acceso) o no («Sin iniciar sesión», con hace cuántos días se habilitó). El
filtro junto al buscador separa las que ya iniciaron sesión de las que no.
Las confirmaciones (deshabilitar un acceso, eliminar un usuario, enviar el
acceso) usan la ventana de confirmación del sistema.
SIN INICIAR SESIÓN (17-11-2026): pestaña «Sin iniciar sesión» con las personas
de acceso vigente que llevan 5 DÍAS o más sin entrar al portal (cliente,
usuario, último ingreso o «Nunca ha entrado», días sin entrar y botón
«Usuarios» para reenviarle el acceso). No aparecen los usuarios DESACTIVADOS ni
las cuentas deshabilitadas o expiradas; la cuenta principal de un RUT cuenta
solo si no tiene usuarios activos. Cada mañana (09:00) llega un aviso a la
campana: a los administradores con todos, y al vendedor dueño de la cartera con
los de sus clientes. Cada persona se avisa una vez por racha de inactividad (si
vuelve a entrar y deja de hacerlo, se avisa de nuevo). En la ventana «Usuarios»
de un cliente y en la sección Usuarios del portal, los usuarios desactivados ya
no se listan: el enlace «Ver desactivados» los muestra para reactivarlos.

### Portales públicos (sin sesión interna)
- /portal — Portal del Cliente: entra con RUT + N° de cotización; ve sus
  cotizaciones, documentos y puede subir archivos.
- /portal-cliente — Portal de Stock del cliente: acuerdo de confidencialidad,
  inventario propio con semáforo, y generación de solicitudes de cotización
  que llegan al sistema. GESTIÓN DE STOCK: buscador por producto, SKU, marca
  o ubicación; «Guardar stock» muestra antes un resumen de cambios (nuevos,
  modificados con antes → después, quitados) para confirmar; el administrador
  de la cuenta ve en cada producto los últimos 5 movimientos de stock (quién y
  cuándo; el «quién» se registra desde octubre 2026). DESCARGAR EL INVENTARIO
  (nov 2026): el botón «Descargar» de Gestión de Stock y el de la pestaña
  Inventario bajan el inventario COMPLETO de la sucursal elegida en Excel
  (.xlsx) o en PDF, sin importar lo escrito en el buscador. En Gestión de Stock
  sale con ubicación, stock, umbrales bajo y crítico, precio, total y estado, y
  el mismo botón ofrece además el reporte de «Solo stock bajo y crítico». En
  Inventario sale con costo promedio y valorización, y el Excel trae la hoja
  «Lotes» (cada ingreso con stock y su costo). Incluye el Explorador de precios: el cliente busca un
  insumo por palabra clave y el portal compara en vivo los precios de las
  tiendas dentales chilenas online (la tienda propia amsodentmedical.cl SIEMPRE
  primera y destacada, más Orbis, Gexa, SP Dental, Clandent, J-Dent, Techdent y
  Denteeth), guardando un histórico por producto (mínimo registrado
  y variación contra la captura anterior), estilo Knasta/SoloTodo.
- FACTURAS del portal (/portal-cliente, pestaña «Facturas», nov 2026): todas
  las facturas y boletas emitidas de las cotizaciones del cliente con su
  condición de pago (la de la cotización), emisión, vencimiento, total, saldo y
  estado (en plazo, por vencer, vencida, en cuotas, pagada, anulada con nota de
  crédito); KPIs Facturado / Por pagar / Vencido, buscador y filtro por estado;
  el detalle muestra neto/IVA/total, notas de crédito y débito, pagos, factoring,
  OC, guías y PDF. Mismo cálculo que Seguimiento de Pagos (src/lib/cuentasFacturas.js).
  La ven admin y asistente de la cuenta; módulo «Facturas» en Módulos por cliente.
- /despachos — Portal de Despachos internos: estado, evidencia (fotos/PDF
  hasta 20 MB), firma de recepción dibujada y bitácora.
- /portal-chofer — Portal del Chofer: sus viajes, cambio de estado, foto de
  evidencia y ubicación en vivo cuando está "En ruta".
- /evento, /evento-vina — inscripción a eventos; /sorteo/<enlace> — registro a cada sorteo (destino de su QR).
RECEPCIÓN (pestaña del portal del cliente, nov 2026): sirve para cargar stock
según lo que llegó. «Nueva recepción» pregunta con qué documento llegó la
mercadería: Guía de despacho, Factura o Despacho interno de Amsodent —se elige
de la lista (los ya recibidos vienen marcados) y sus productos, cantidades y
precios netos llegan precargados para confirmar lo recibido— o «Sin documento»
(se arma a mano con productos del inventario o nuevos). Cada producto recibido
entra al Inventario como un lote con su costo, sube el stock y recalcula el
precio unitario promedio. Queda el historial con su documento, quién la
registró y el detalle. Requiere la migración 20261105_portal_recepciones.
En Gestión de Stock la columna del precio se llama «Precio unit. promedio» y
el stock solo puede DISMINUIR (botón «−» o escribiendo una cantidad menor; el
campo no acepta un número mayor al guardado): lo que entra se registra en
Recepción o en Inventario. Eliminar un usuario de la cuenta pide confirmación en una ventana
propia del portal (ya no el diálogo del navegador).

## MÓDULOS — GRUPO REPORTES

### Panel de Indicadores (/panel-indicadores, /panel-publica, /panel-particular)
KPIs globales y por tipo de cliente. REGLAS DE ORO: una cotización cuenta como
adjudicada solo cuando tiene documento OC (pública) o boleta/efectivo
(particular); la fecha de adjudicación es la fecha de la primera OC. Columna
"Ventas" = suma de guías de despacho (neto); columna "Adjudicado" = suma de OC
(neto); en particulares ambas salen de boletas/facturas. Los KPIs de
adjudicadas y de VENTAS TOTALES se abren con clic y muestran el detalle de
documentos con export a Excel. Orden del panel: KPIs → Avance de Metas
(global + tarjeta por ejecutivo, solo equipo de ventas) → gráficos →
indicadores → Resumen por Región → COMPARATIVO DE FACTURACIÓN Bsale vs
sistema (neto emitido en Bsale — facturas+boletas−NC — contra las
facturas/boletas registradas; solo admin) → ÓRDENES DE COMPRA CON SALDO POR
CONSUMIR (OC − despachado/facturado, SIN filtro de fecha, con export). El
panel Particular incluye el embudo Prospecto → Contactado → Cotiza → Compra,
más el KPI de VENTA TOTAL del mes (neto).

### Análisis Mercado Público (/analisis-mercado-publico) — solo admin
Compara nuestra postulación vs el ganador real de cada licitación (datos de la
API de Mercado Público, sincronización nocturna): brechas de precio,
competidores frecuentes, simulador de descuento con recomendación de DamarIA, y
el panel de diferencias contra el Panel de Indicadores (conciliación por causa,
inconsistencias de estados, export). Al pie: ANÁLISIS DE PRODUCTOS de nuestras
fichas (qué ganamos/perdemos y a qué precio) y ANÁLISIS GLOBAL DE PRODUCTOS
"sin haber licitado": barre las licitaciones ADJUDICADAS de todo Mercado
Público de los últimos 30 días que calzan con el catálogo de palabras clave y
muestra por producto los procesos, cantidades, precio unitario adjudicado
promedio, monto y ganador frecuente. Se actualiza SOLO cada día a las 06:00
(MP_ANALISIS_GLOBAL_AUTO); si una corrida falla o se corta, el panel muestra
el motivo y conserva el resultado anterior. Refrescarlo a mano gasta ~110
llamadas del ticket (solo exploradores autorizados).
ROBOT de Mercado Público (desde 2026-10-21): todas las consultas a la API
(sincronización de fichas, Revisar estados, Confirmar postulaciones,
exploración, análisis global) las hace un robot en segundo plano desde una
cola. Los botones encolan y responden al tiro; la pantalla muestra el avance
("el robot está consultando: X de Y") y se puede cerrar la pestaña sin cortar
nada. Si la cuota diaria del ticket se agota, el robot se pausa hasta el día
siguiente; si la API deja de responder, reintenta a los 10 minutos. La
pantalla avisa en ambos casos. Si el aviso dice que el robot NO está activo,
hay que revisar el servicio worker en Railway (APP_ROL=worker).
ANÁLISIS HISTÓRICO DE PRODUCTOS EN COTIZACIONES (nov 2026): todo lo que hemos
cotizado, público o particular, no solo lo sincronizado desde Mercado Público.
«Productos cotizados» lista una fila por producto (agrupado por SKU, o por
nombre si no tiene) con cotizaciones, ganadas y su %, unidades cotizadas y
adjudicadas, precio promedio, promedio ganador, mínimo, máximo y último precio.
Se filtra por período (12 meses, 24 meses o todo), tipo (Mercado Público o
particulares) y texto; se ordena por cualquier columna, se pagina y baja a
Excel. Un clic en un producto abre su historial de precios (gráfico, resumen y
todas sus cotizaciones, paginadas). La búsqueda del historial es por palabras
en cualquier orden y sin tildes, y trae todas las cotizaciones. La tabla
requiere la migración 20261105_productos_cotizados_resumen; la búsqueda por
producto funciona sin ella. El precio es el cotizado (incluye el flete
prorrateado cuando la cotización lo llevaba).

### Panel de Ejecutivos (/cotizaciones-vendedor)
Rendimiento por vendedor: cotizaciones, adjudicaciones, ventas y resumen
comercial. «INGRESADAS» SON COTIZACIONES ÚNICAS (desde el 28-11-2026): si un
mismo proceso de compra se ingresa más de una vez —alternativa con el mismo ID
y un sufijo («3561-585-COT26-1», «…-3», «… 1») o cotización hija— cuenta solo
la primera que se ingresó, para quien la ingresó (aunque sea de un mes anterior
o de otro vendedor). Las demás van a la columna «Duplicadas» de quien las hizo
y no suman a «Ingresadas», «Pend.», «Perd.» ni al avance de la meta. Si la
primera está Descartada o Desierta, cuenta la siguiente. «Adj.» no cambia: se
cuenta por la primera orden de compra, sea la original o la alternativa.

## MÓDULOS — GRUPO METAS

### Definición de metas (/metas)
Meta neta y meta de cantidad por vendedor y mes; aquí se asigna el CANAL de
cada vendedor (Vendedor Terreno, Tienda, Mercado Público, Página Web,
Freelance, etc.), que determina qué tablas de comisión se le aplican. Muestra
avance, cumplimiento, brecha, proyección y ritmo del mes. Incluye al pie la
tabla "Resumen por Canal" (meta, avance, cumplimiento y brecha agregados por
canal; antes era la página separada "Resumen canales", hoy fusionada aquí).
Clic en el Avance Neto de un vendedor o en Cumplimiento Global abre el
detalle de las guías de despacho y boletas que componen el avance (export a
Excel). El avance se mide por los montos NETOS de guías de despacho
(públicas) y boletas/facturas o efectivo (particulares) de cotizaciones
adjudicadas en el mes.

### Comisiones (/comisiones) — admin y jefe_ventas
Pestaña Configuración: 4 tablas de tramos por canal (venta, margen,
productividad, conversión; columna "Desde" = umbral del tramo) con copia entre
canales. Pestaña Cálculo: la liquidación del mes por vendedor con la fórmula
Comisión = (Full venta + Full productividad) × ×Margen × ×Conversión.

## MÓDULOS — GRUPO COMUNICACIÓN

### Mi Correo (/buzon)
Cliente de correo integrado (OAuth de Google): carpetas, etiquetas propias,
búsqueda, adjuntos y redacción. Si Google deja de aceptar la conexión (caducó
o fue revocada), el sistema la desconecta solo y el buzón vuelve a pedir
«Conectar cuenta de Google»; mientras tanto los correos de documentos (guía,
factura, boleta) salen igual por la cuenta compartida y la ventana de envío
avisa que hay que reconectar.

### Chat Grupal (/bitacora-cotizaciones)
Salas grupales y directos 1 a 1, con contador de no leídos en el menú. Las
tomas de Mercado Público publican tarjetas en la sala General y se replican al
grupo de WhatsApp del equipo. Incluye la bitácora de cotizaciones ingresadas.

### Notificaciones (campana del encabezado)
Avisos en la plataforma: stock crítico/bajo de clientes, documentos subidos por
el portal, recordatorio de equivalencias (cada 2 horas, 08:00-20:00) y facturas
vencidas (a jefe_ventas_especial, 08:00). Clic en la notificación navega al
recurso.
Orden de compra cargada por otra persona (desde 2026-11-04): cuando alguien
que no es el vendedor de la cotización le carga una orden de compra, el
vendedor (vendedor_correo o, si no hay, creado_por) recibe el aviso
«oc_cargada» en la campana, una ventana flotante abajo a la derecha de la
plataforma («Ver cotización» abre el detalle; «Entendido» la marca leída) y
un correo con el detalle (quién la cargó, N° de OC, monto neto, cliente). Si la
carga el mismo vendedor, no se avisa.
Desde nov 2026 además: PEDIDO DEL PORTAL — cuando un pedido del portal llega
a Amsodent (lo envía el administrador de la cuenta del cliente, o lo aprueba si
lo armó un asistente) lo reciben en la campana y en una ventana flotante los destinatarios configurados,
TODOS los administradores y el vendedor dueño de la cartera del cliente; «Ver
pedido» abre la bandeja con ese pedido desplegado. PRECIO ACTUALIZADO — aviso a
todo el equipo cuando cambia una lista de precios de un producto. DOCUMENTO POR
VENCER — aviso a los administradores a 30, 15 y 7 días del vencimiento y el
día que vence. QUIEBRE DE STOCK — cuando en Gestión de compras se declara el
quiebre de un producto, el vendedor de cada cotización que lo tiene por
despachar recibe el aviso en la campana, una ventana flotante («Ver
cotización») y un correo; si hay documento de respaldo, va adjunto al correo
y se descarga desde la campana o la ventana flotante.

## MÓDULOS — GRUPO HERRAMIENTAS

### Sorteo (/sorteo-registros) y Evento (/evento-inscripciones)
Sorteos (desde 2026-10-29 pueden existir varios a la vez): con «Nuevo sorteo»
se crea uno con título, subtítulo, universidad, premio y colores; cada sorteo
tiene su QR custom (descargable en PNG, SVG o como afiche) que lleva al
formulario público /sorteo/<enlace>, donde la gente deja nombre, correo, si
es estudiante de la universidad y en qué año va. Desde el panel se eligen
los participantes del sorteo, se filtran y exportan a Excel, se cierran o
abren las inscripciones, se envía correo a los inscritos y «Elegir ganador»
sortea uno al azar (se puede repetir para más ganadores o limpiarlos).
Evento: KPIs, filtros, QR del portal del evento (generar, copiar link,
descargar PNG), invitaciones por correo con estado de envío y reenvío,
confirmación de asistencia.

### Audiovisual/RRSS (/audiovisual) — dic 2026 — permiso "audiovisual"
Calendario de grabaciones, eventos y publicaciones. Lo ven los administradores
y quienes tengan «Audiovisual/RRSS» en su perfil de permisos (Usuarios →
Perfiles); quien entra puede agregar, corregir y eliminar.
SOLO CALENDARIO (desde el 30-12-2026): para personas que no necesitan un usuario
completo, en Usuarios se elige el rol «Solo calendario: completo» o
«Solo calendario: ver». Inician sesión donde siempre y llegan directo al
calendario, sin menú ni ningún otro módulo. Con «completo» agregan, corrigen y
eliminan; con «ver» solo miran, abren los días y descargan archivos.
ACTIVIDADES: «Nueva actividad» pide título, tipo (grabación, Grabación Rebeca
—desde el 30-12-2026—, evento, sesión de fotos, publicación en redes, otro) y fechas «Desde» y «Hasta» (un día o un
rango, hasta 92 días). Opcionales: hora, lugar, responsable, participantes y
descripción. Estado: planificada, realizada o cancelada. En el calendario, una
de varios días es una barra que cruza todos los suyos; un clic en la barra la
abre para editarla. Los botones de tipo filtran.
ARCHIVOS DESDE LA ACTIVIDAD (desde el 29-12-2026): «Nueva actividad» y «Editar
actividad» tienen al final «Imágenes, archivos y enlaces», con botones o
arrastrando. Se suben al guardar («Cancelar» los descarta) y quedan en el día de
la actividad; si dura varios días se elige en cuál («Día en que quedan»). Al
editar se ven también los que ya tiene ese día y se pueden eliminar.
ABRIR EL DÍA: clic en el día. Muestra sus actividades, la pauta de grabación
(puntos con hora opcional, qué se graba y detalle, que se marcan como listos),
las observaciones (se guardan con su botón) y las imágenes, archivos y enlaces.
Archivos de hasta 20 MB cada uno: imágenes, PDF, Word, Excel, PowerPoint, audio
o video corto; un video más largo va como enlace.
Lo anotado es del DÍA, no de la actividad: dos actividades del mismo día lo
comparten y eliminar una actividad no lo borra. Al cambiar la fecha de una
actividad, una casilla permite mover también lo anotado; lo de un día que
comparte con otra actividad se queda y se avisa.
Requiere la migración 20261222_audiovisual.

### Comunidad Amsodent (/comunidad-registros) — permiso "comunidad"
Desde el 17-11-2026 reúne a TODAS las personas y clínicas: la lista une, en
vivo, a quienes llenaron el formulario del QR (/comunidad), a los
participantes de los SORTEOS, a los inscritos en los EVENTOS y a las clínicas
RASTREADAS en Google Maps. Una persona se reconoce por su correo: si está en
varias partes sale una sola fila con todas sus fuentes (pastillas).
CATEGORÍAS: toda fila tiene una de siete — Estudiante, Clínica, Doctor
Particular, Doctor Docente, Doctor Docente y Profesional Privado, Doctor
Docente y Profesional Público, Cliente Rastreado. Mientras nadie la elija, el
sistema PROPONE una según el origen (estudiante del formulario o del sorteo →
Estudiante; profesor de un evento → Doctor Docente; el resto de los dentistas →
Doctor Particular; clínica rastreada → Cliente Rastreado) y la muestra con
borde punteado y «Propuesta · confirmar». Se cambia en la lista de la columna
Categoría de cada fila (queda guardada) o a varias a la vez: se marcan las
filas (o «Marcar las N del filtro»), se elige la categoría y «Aplicar
categoría». Pastillas de categoría con su cantidad (un clic filtra; «Por
confirmar» = las que siguen con la propuesta), filtros por texto, categoría,
fuente y fechas, y Excel con todo.
RASTREO DE CLÍNICAS (el bot, pestaña «Rastreo de clínicas»): se elige región y
comuna y «Buscar clínicas». Trae de GOOGLE MAPS las clínicas dentales de la
comuna con nombre, teléfono, página web, dirección, comuna y región; después
entra a la página web de cada una (de a pocas, con barra de avance; se puede
detener) para sacar el CORREO y el WHATSAPP, que Google Maps no publica. Si la
página no trae WhatsApp y el teléfono es celular, queda «WhatsApp probable».
El resultado es una tabla para revisar: vienen marcadas las clínicas dentales
con dirección en la comuna que aún no están guardadas; dos casillas dejan ver
también las de comunas vecinas y lo que no es dental (hospitales, CESFAM,
centros médicos); se descarga en Excel. «Guardar N en Comunidad como Cliente
Rastreado» es el único paso que guarda: cada lugar se guarda una sola vez
(volver a rastrear la comuna solo actualiza sus datos y respeta su categoría)
y queda la bitácora de comunas rastreadas. Usa la clave de Google del servidor
con «Places API (New)» (hasta 18 consultas por comuna). Guardar categorías y
clínicas requiere la migración 20261117_comunidad_categorias_rastreo.
MAILING A LA COMUNIDAD (pestaña «Mailing», desde el 19-11-2026): correo en
tres pasos. 1) PARA QUIÉN: toda la comunidad, una o más categorías, el filtro
puesto en la lista o las filas marcadas (en la lista, con filas marcadas,
«Enviar correo» abre el mailing apuntado a ellas); a cada correo le llega una
sola vez y quedan fuera las filas sin correo y quienes se dieron de baja.
2) QUÉ SE ENVÍA: asunto, mensaje ({nombre} pone el nombre de cada persona o
clínica), imagen o flyer opcional (con link) y botón opcional; sale con el
logo de Amsodent. 3) «SIMULAR» muestra a cuántos llega, a quiénes no y por
qué, y la vista previa, sin enviar nada; «Enviarme una prueba» lo manda solo a
quien redacta; con la simulación a la vista se habilita «ENVIAR» (pide
confirmar). Sale uno por persona desde el servidor y las respuestas llegan a
contacto@amsodentmedical.cl. «Envíos» muestra cada mailing con su avance, aperturas y
fallidos (se despliega para ver cada destinatario). Cada correo lleva el
enlace «date de baja»: quien lo usa queda en «Dados de baja» y no recibe más
mailings (ahí se anota una baja a mano o se reactiva). Gmail limita los
envíos diarios de la cuenta (500 común, 2.000 Workspace). El enlace de baja y
el historial requieren la migración 20261119_comunidad_mailing; sin ella el
correo sale igual, con el pie «responde BAJA».
También: QR del portal /comunidad, reenvío del correo de bienvenida (solo a
quien llenó el formulario) y eliminar (quien solo está en un sorteo o evento
se administra desde ese módulo).
FLUJO DE CAMPAÑA (desde el 3-12-2026; pestaña «Flujo de campaña» o «Crear flujo de
campaña» en un mailing enviado): seguimiento persona por persona en tres
pasos: Mailing → WhatsApp → Llamada. Parte de un mailing ya enviado. Quien no
responde el correo en los días definidos pasa a WhatsApp; quien no interactúa
por WhatsApp pasa a Llamada. En cada paso se marca «Respondió» (cierra a esa
persona), «WhatsApp enviado» (el botón abre WhatsApp con el mensaje escrito)
o el resultado de la llamada. La plataforma nunca llama sola.
El embudo muestra cuántos hay en cada paso. La baja del correo cierra el
contacto; sin teléfono se cierra «sin teléfono» al vencer el plazo del correo.
Requiere la migración 20261203_campanas_flujo.sql.
FIN DEL CICLO Y ASIGNACIÓN A EJECUTIVO (desde el 17-12-2026): cuando una
persona sale del flujo (respondió o se cerró sin respuesta) su fila ofrece
«Asignar» (o «Asignar a ejecutivo» al marcar varias): se elige a alguien del
equipo comercial (roles de venta) y una nota opcional. Quien sigue en curso
no se puede asignar todavía. Al ejecutivo le llega el aviso «campana_asignada»
en la campana y en una ventana emergente abajo a la derecha, y ve lo suyo en
el menú «Contactos de campaña» (/contactos-campana): contacto, teléfono,
campaña, cómo terminó (respondió por WhatsApp, interesado en la llamada, sin
respuesta…), la nota y el historial. Ahí anota el SEGUIMIENTO: Contactado,
Cotizó, Compró o Descartado, con una nota. Cada ejecutivo ve solo lo suyo;
quien tiene el módulo Comunidad y los administradores ven lo de todos, con
filtro por ejecutivo. Cuando ya no queda nadie en curso la campaña muestra la
franja «Ciclo terminado» con el botón para asignar a los que respondieron y
no tienen ejecutivo, la lista de campañas dice «Ciclo terminado» y quien creó
la campaña recibe UN aviso («campana_ciclo_terminado»; si alguien se reabre y
el ciclo vuelve a terminar, avisa otra vez). Reasignar y «Quitar asignación»
están en el detalle de la fila; asignar funciona aunque la campaña esté
cerrada. No se envía correo: el aviso es campana y ventana emergente.
RESULTADOS DE LA CAMPAÑA (desde el 17-12-2026): pestaña «Resultados» dentro de
la campaña, con el embudo: contactos → correo entregado → abrieron el correo
(aproximado) → respondieron → asignados a ejecutivo → gestionados por el
ejecutivo → cotizaron → compraron. Cada etapa muestra la cantidad, el % del
total y el % sobre la etapa de la que viene («Respondieron» se mide contra los
correos entregados, no contra las aperturas, que son aproximadas). Además: por dónde respondieron
(Mailing, WhatsApp, Llamada), WhatsApp enviados y llamadas registradas,
cerrados por motivo y una tabla por ejecutivo (asignados, sin gestionar,
gestionados, cotizaron, compraron, descartados). «Gestionados», «Cotizaron» y
«Compraron» salen del seguimiento que anota cada ejecutivo, no de las
cotizaciones de la plataforma. Todo esto requiere la migración
20261218_campanas_flujo_asignacion.sql; sin ella el flujo funciona igual pero
no ofrece asignar.
WHATSAPP AUTOMÁTICO DEL FLUJO (desde el 3-12-2026): con un número de campañas
APARTE conectado por Green API (no es el del Chat Grupal), la plataforma envía
sola el WhatsApp del paso 2. En la campaña, el recuadro «WhatsApp automático»
muestra si el número está conectado, cuántos salieron hoy, la cola y el
horario. «Activar envío automático» simula primero (a quiénes, el mensaje de
ejemplo, en cuántos días sale la cola) y luego activa: cada persona que llega
al paso WhatsApp entra sola a la cola. Con filas marcadas, «Enviar por
WhatsApp» (también con simulación). Ritmo para que WhatsApp no bloquee el
número: de a uno, pausa al azar de 75 a 120 s, lunes a viernes de 10 a 18 h
(hora de Chile), tope de 60 al día y máximo 3 días seguidos (ajustable con
variables, con topes de 200 al día y 8 horas). Antes de escribir comprueba
que el número tenga WhatsApp: si no, pasa a Llamada. Estados por fila: «En
cola», «Enviando», «Enviado solo», «No salió» (con el motivo). Respuesta: la
persona queda «Respondió» con su texto a la vista y quien creó la campaña
recibe un aviso en la campana; si contesta BAJA no se le escribe más.
«Pausar» detiene la campaña (la cola vuelve a quedar a mano); «Quitar de
cola» saca a una persona. Si el número se desconecta o lo bloquean, llega un
aviso. Configuración (la hace un administrador): instancia de Green API en
plan Business (el gratis solo deja escribir a 3 chats), variables
WHATSAPP_CAMPANAS_INSTANCE, WHATSAPP_CAMPANAS_TOKEN y
WHATSAPP_CAMPANAS_WEBHOOK_SECRET en el servidor, y el webhook de la instancia
apuntado a /api/comunidad/campanas-whatsapp/entrante/<secreto>. Requiere la
migración 20261203_campanas_flujo_whatsapp.sql. Sin número conectado, el
WhatsApp se escribe a mano como antes.

### Marcar Asistencia (/marcaje)
Reloj de marcaje de entrada/salida con geolocalización puntual: pide el GPS al
marcar, y si el marcaje cae fuera del radio de la oficina queda etiquetado
"Fuera de radio" (según normativa de la Dirección del Trabajo). Comprobante en
pantalla e historial propio.

### Mi Ficha (/mi-ficha) — todos
El portal del trabajador: vacaciones disponibles, días administrativos,
antigüedad, liquidaciones (ver detalle y FIRMAR digitalmente), documentos,
evaluaciones y solicitudes de vacaciones/permisos (enviar y anular).
Sección «Evaluación 360°» (nov 2026): ahí están los formularios que a la persona
le toca responder (su autoevaluación, sus pares, su jefatura o su equipo), sus
objetivos del período y su informe cuando RR.HH. lo publica. Cada formulario
pide una nota por competencia (o «No aplica»), comentario opcional y preguntas
abiertas; se puede «Guardar borrador» y seguir después, y al «Enviar» queda
cerrado (si hay que corregir, RR.HH. lo reabre mientras el ciclo siga en
curso). En un ciclo anónimo lo que se responde sobre un par o sobre la jefatura
se muestra sin nombre y solo agregado; tampoco RR.HH. ve qué respondió cada
persona. La evaluación que hace una jefatura sobre su equipo sí aparece
identificada como «Jefatura». El informe compara cómo se ve la persona con cómo
la ven (radar y tabla por competencia), muestra fortalezas, oportunidades,
puntos ciegos (se evalúa más alto de lo que la ven) y fortalezas ocultas, el
cumplimiento de objetivos, los comentarios y el plan de desarrollo; al final se
puede confirmar la lectura y dejar un comentario. Si el ciclo lo permite, la
jefatura ve ahí mismo los informes de su equipo directo. Los avisos llegan a la
campana («Evaluación 360° por responder», «Informe 360° disponible»).

### Repositorio de documentos (/repositorio-documentos) — nov 2026
Los documentos de la empresa que se piden una y otra vez: patente comercial,
estatutos, cartas de garantía, certificados y otros. Cada uno tiene nombre,
tipo, fecha de emisión, fecha de vencimiento (vacía = no vence), descripción y
su archivo (PDF, imagen, Word o Excel, hasta 20 MB). VIGENCIA: Vigente, Por
vencer (a 30 días o menos), Vencido o Sin vencimiento; las tarjetas de arriba
filtran por vigencia y hay filtros por texto, tipo y vigencia. «Descargar» abre
el archivo; «Editar» cambia los datos o reemplaza el archivo (renovación);
«Eliminar» lo quita. A 30, 15 y 7 días del vencimiento y el día que vence,
los administradores reciben el aviso en la campana.
Al descargar las fichas técnicas de una cotización (o desde Productos) una
ventana ofrece agregar documentos del repositorio al mismo ZIP.
Lo ven y descargan todos los usuarios (menú Herramientas). Subir, editar y
eliminar: SOLO administradores (desde el 2026-11-06 ya no hay permiso por
perfil). Requiere la migración 20261105_repositorio_documentos.

### Conectar con Claude (/conector-claude) — dic 2026
Permite preguntarle a Claude (claude.ai, la aplicación de Anthropic; no es
DamarIA) por los datos de la plataforma. Solo consulta: no puede crear,
modificar, emitir ni enviar nada. Lo usan los administradores y quienes tengan
«Conectar con Claude» en su perfil de permisos (Usuarios → Perfiles).
CÓMO SE CONECTA: 1) en Herramientas → «Conectar con Claude» se copia la
dirección (termina en /api/mcp); 2) quien administra la organización en Claude
elige «Agregar conector personalizado» y la pega, una sola vez; 3) cada persona
busca Amsodent en sus conectores de Claude y aprieta «Conectar»; 4) se abre la
plataforma, entra con su usuario y aprieta «Autorizar».
«No se encontró un servidor MCP en esta URL» = se pegó la dirección con la que
se abre la plataforma; hay que pegar la que aparece en esta pantalla.
QUÉ VE: lo mismo que la persona que se conectó. Cotizaciones, clientes,
productos y precios, stock, facturas por cobrar, procesos de Mercado Público y
reportes, cada uno con el permiso de su pantalla; un vendedor ve solo lo suyo y
los costos piden «Ver el costo de los productos». Lo consultado se envía a
Anthropic para responder.
CONEXIONES ACTIVAS: aplicación, fecha de autorización y último uso;
«Desconectar» la corta de inmediato. Cada persona maneja las suyas y los
administradores las de todos. Al bloquear a un usuario o quitarle el permiso,
su conexión deja de responder.
Requiere la migración 20261217_conector_claude.

## MÓDULOS — GRUPO ADMINISTRACIÓN

### Recursos Humanos (/recursos-humanos) — solo admin
9 pestañas: Tablero, Trabajadores (ficha completa: datos, jornada, AFP/salud,
documentos en bucket privado), Contratos (borrador → enviado a firma → firmado;
firma digital de empresa), Liquidaciones (generación masiva con normativa
chilena: AFP, salud, impuesto; PDF), Asistencia (resumen por persona y detalle
por día sobre los marcajes), Evaluaciones, Evaluación 360°, Solicitudes
(aprobar/rechazar vacaciones y permisos de Mi Ficha) y Prevención (D.S. 44:
checklist y registro art. 72).

FICHAS DESDE USUARIOS (nov 2026). Todo Recursos Humanos (Evaluación 360°,
liquidaciones, asistencia) lista las FICHAS activas de Trabajadores, no las
cuentas de usuario: si alguien «no aparece» al elegir personas evaluadas, es
porque tiene cuenta pero no ficha. El botón «Fichas desde usuarios» (pestaña
Trabajadores) o «Crear fichas desde usuarios» (Evaluación 360° > Participantes y
matriz) abre una simulación con cada usuario sin ficha; se desmarca a quien no
corresponda (cuentas compartidas, externos; las bloqueadas parten desmarcadas) y
al confirmar se crean las fichas activas con nombre, correo y cargo de la firma.
Si ya existe una ficha sin correo con el mismo nombre, solo le pone el correo en
vez de duplicarla. Nunca borra ni cambia otros datos. Después hay que completar
área, jefatura y sueldo en cada ficha: con sueldo 0, la generación masiva de
liquidaciones crea un borrador en cero para esa persona.

EVALUACIÓN 360° (pestaña de Recursos Humanos, nov 2026; solo admin). Cada
persona se autoevalúa y recibe la evaluación de su jefatura, sus pares y su
equipo a cargo, junto con el cumplimiento de sus objetivos. Se trabaja por
CICLOS con cuatro estados: Borrador (se arma todo, nadie ve nada), En curso (la
gente responde desde Mi Ficha), Cerrado (no se reciben respuestas; RR.HH.
revisa) y Publicado (cada evaluado ve su informe). Se puede reabrir un ciclo
cerrado y retirar una publicación; a Borrador solo se vuelve si nadie ha
empezado a responder.
- Instrumento: competencias con peso, categoría y «quién la responde» (todos o
  solo ciertos evaluadores; ej. las de liderazgo solo el equipo a cargo);
  escala de 3 a 10 puntos con etiquetas, «No aplica» y comentario obligatorio en
  notas bajas; preguntas abiertas; peso por tipo de evaluador (autoevaluación,
  jefatura, pares, equipo a cargo, otros; con peso 0 responde pero no mueve la
  nota); peso de competencias frente a objetivos (por defecto 70/30); niveles de
  desempeño por tramos de porcentaje; anonimato y mínimo de respuestas por
  grupo. Plantillas: Integral 360°, General, Equipo comercial; también «Duplicar»
  un ciclo. Con el ciclo ya iniciado el instrumento y el anonimato quedan fijos;
  solo se ajustan ponderaciones, niveles y datos del ciclo.
- Participantes y matriz: se eligen los evaluados; «Simular matriz» propone
  quién evalúa a quién y «Aplicar» la guarda (solo agrega, nunca borra). La
  jefatura y el equipo salen de la jefatura de cada ficha. PARES: por defecto
  «Pares por persona» está en «Todos», es decir, todas las personas evaluadas
  del ciclo se evalúan entre sí (menos su jefatura y su equipo, que ya la
  evalúan en su columna); no depende de la jefatura ni del área. Con «Hasta N»
  se limita a N pares y ahí sí se eligen entre quienes comparten jefatura (o
  área). Avisa las fichas sin jefatura o sin correo: sin correo no se puede
  responder. Se ajusta a mano con + y x: el + de cada columna abre «Agregar
  evaluador», donde «Quién evalúa» permite marcar a varias personas o la fila
  «Todos» y agregarlas de una vez (a quien ya evalúa a esa persona no se le
  cambia nada).
- Objetivos: por persona, con indicador, unidad (porcentaje, número, monto,
  sí/no), meta, valor real y peso; «menos es mejor» para reclamos o atrasos.
  Cumplimiento = real ÷ meta, con tope de 120 %; quien no tiene objetivos
  medidos se evalúa solo por competencias.
- Seguimiento: avance por evaluador (quién falta, nunca qué respondió),
  «Recordar pendientes» (primero muestra a quiénes les llegará el aviso en la
  campana) y «Reabrir» un formulario enviado.
- Resultados: tabla por persona (resultado final %, nivel, competencias,
  autoevaluación, objetivos, respuestas), mapa de competencias del equipo e
  informe individual, donde RR.HH. escribe la retroalimentación y el plan de
  desarrollo. Nota de competencias = promedio por competencia ponderando cada
  tipo de evaluador (si un grupo no responde, su peso se reparte); resultado
  final = competencias y objetivos según su peso.
- Anonimato: en un ciclo anónimo las notas y comentarios de pares, equipo y
  otros se muestran sin nombre y agregados, también en el panel. Si un grupo
  tiene menos respuestas que el mínimo (3 por defecto) se funde con los demás
  grupos anónimos; si ni así alcanza, cuenta en la nota pero no se desglosa ni
  se muestran sus comentarios. La jefatura y la autoevaluación siempre se ven.
- Requiere la migración 20261119_rrhh_evaluacion_360.

### Usuarios (/usuarios)
Cuentas y roles: crear usuario (genera contraseña temporal), editar, reset de
clave, eliminar. Perfiles de permisos configurables por módulo. También existen
cuentas internas sin correo real (username + dominio interno) que puede crear
el admin.
Rol «Solo calendario» (desde el 30-12-2026), en dos versiones: completo
(agrega, edita y elimina en el calendario) o ver. Esa persona solo entra al calendario Audiovisual/RRSS; no lleva
perfil de permisos y no aparece como vendedor ni para asignarle clientes, metas o
solicitudes. Si después necesita más, se le cambia el rol en «Editar».
Ingreso a la plataforma (/login) — nov 2026: el equipo interno entra de dos
formas, a la misma cuenta: (1) correo o usuario + contraseña, como siempre;
(2) «Continuar con Google», con la cuenta de Google del MISMO correo de acceso
(Gmail o Google Workspace). No se configura nada por usuario: Google reconoce el
correo y entra a ese usuario con sus mismos permisos; la contraseña sigue
sirviendo. Google NO crea usuarios: solo entra quien ya tiene usuario creado en
Usuarios. Si alguien elige una cuenta de Google cuyo correo no tiene usuario, ve
«La cuenta … no está registrada en la plataforma de Amsodent» y queda fuera:
debe elegir la cuenta correcta o pedir a administración que le cree el usuario
o le corrija el correo de acceso (el correo alterno no sirve para entrar).
Al entrar con Google el CORREO QUEDA CONECTADO solo: Google pide de una vez los
permisos de Gmail y de Calendar y, al aceptarlos, Mi Correo, el envío de
correos desde la plataforma y la sincronización con Google Calendar quedan
funcionando con esa cuenta, sin pasar por «Conectar cuenta». Google pregunta
solo la primera vez. No se conecta en tres casos: si la persona desmarca los
permisos de Gmail en la pantalla de Google; si ya había conectado a mano OTRA
cuenta para enviar (se respeta esa); o si entra con contraseña (ahí se usa
«Conectar cuenta» en Mi Correo, como siempre). Esto es solo para el equipo
interno: el Portal del cliente, el de choferes y el de despachos tienen su
propio ingreso.

### Monitoreo de Usuarios (/monitoreo)
Presencia en tiempo real: en línea, inactivo, conectado en horario (09-19),
desconectado.

### Monitoreo de Alertas (/monitoreo-alertas)
Para administración y jefaturas de ventas (módulo monitoreo_alertas): las
alertas de la campana de cada persona en un período (7, 30, 90 días o 6 meses)
con % leídas, tiempo de lectura y CUMPLIMIENTO, evaluado contra lo que pide cada
alerta: cierre próximo → postulada (si cerró sin postular: incumplida);
resultados → resultado registrado; aprobación por peso → resuelta; equivalencias
→ alternativa creada; cobranza → factura pagada o gestión registrada después
del aviso; factoring/factura vencida → pagada; correos (OC, guía, despacho) →
enviados o descartados. Las demás (cambios de estado MP, adjudicadas,
aprobadas…) son informativas. Tabla por persona (un clic filtra) y detalle.

### Monitoreo de Asistencia (/monitoreo-marcajes)
Mantenedor de oficinas (coordenadas + radio en metros + trabajadores asignados)
y tabla de todos los marcajes con distancia a la oficina.

### Monitoreo del Sistema (/monitoreo-sistema) — solo admin
Logs técnicos en vivo (errores, latencia, trace ID, migas de pan de lo que hizo
el usuario antes del error) y pestaña de problemas.

## DAMARIA (la IA de la plataforma)

DamarIA es la marca de TODA la inteligencia artificial de Amsodent (ícono: un
girasol 🌻). Hoy ayuda en:
- Centro de Ayuda (/ayuda): responde cómo usar la plataforma (todos los roles).
- Widget flotante de datos (solo admin): consultas en lenguaje natural sobre la
  base de datos, con gráficos, tablas, export a Excel/PDF y voz.
  Se puede mover: el botón del girasol se arrastra, y el panel abierto se
  arrastra desde su cabecera (doble clic en la cabecera lo devuelve a la
  esquina). La posición queda recordada en ese navegador.
- Lectura de documentos: al subir una factura o guía en Trazabilidad, el botón
  del girasol extrae número, fecha, monto y courier automáticamente.
- Recomendación de precios en el simulador del Análisis Mercado Público.

## CONCEPTOS Y REGLAS TRANSVERSALES

- MONTOS: todos los documentos se guardan en NETO; el bruto = neto × 1,19. La
  Nota de Crédito es la excepción. Al registrar un pago se digita el bruto.
- ESTADOS DE COTIZACIÓN: En espera → Adjudicada / Perdida / Desierta /
  Descartada / Cancelada; "Pendiente Aprobación" si margen < 20%;
  "Pendiente Aprobación Peso" si algún producto de los ítems no tiene peso
  registrado en el catálogo (los admin reciben una notificación, completan el
  peso en Productos, recalculan el flete con la calculadora y aprueban con el
  botón "Aprobar peso" para que vuelva a En espera). En ambos estados
  pendientes no se puede generar el PDF. BYPASS: si la cotización ya tiene una
  orden de compra cargada, la aprobación pendiente no retiene — cualquier
  usuario puede avanzar el estado (el cliente ya compró) y al guardar no se
  fuerza de vuelta a los estados pendientes.
- ADJUDICADA REAL: en los paneles manda el documento (OC o boleta), no el
  estado manual.
- TOMAS: máximo 3 postulaciones tomadas vigentes por persona.
- MORA: cliente con facturas vencidas queda bloqueado para nuevas cotizaciones.
- SLA DESPACHO: 3 días hábiles desde la OC (feriados chilenos).
- LISTAS DE PRECIO: Lista 3 = Lista 2 × 1,08 (automática).
- FLETE GRATIS: dos reglas — (1) destino San Bernardo (Región Metropolitana):
  SIEMPRE gratis, sin mínimo de compra y SIN pasar por la calculadora: al
  elegir esa comuna el Flete Estimado queda fijo en "GRATIS · $0", la
  calculadora se deshabilita y no se exige calcular nada, para cualquier
  origen de la cotización (particular, entidad pública, portal, Mercado
  Público). En cliente particular el PDF lo declara como ítem "Despacho /
  Flete — GRATIS (destino San Bernardo)". (2) compra ≥ $70.000 (bruto) con
  destino en la Región Metropolitana (cualquier tipo de cotización y
  courier). En cualquier otro caso el flete se calcula con la Calculadora de
  Flete.
- FLETE POR PAGAR (solo cliente particular): checkbox en la sección de flete;
  la cotización no cobra flete (queda "POR PAGAR"), el cliente lo paga
  directo al courier al recibir, y el PDF lo declara como ítem "Despacho /
  Flete — POR PAGAR". Con esta opción no se exige calcular el flete.
- ENTREGA EN LOCAL (solo cliente particular): casilla junto a "Flete por
  pagar"; el cliente retira en nuestro local, el flete queda en $0 y el PDF lo
  declara como ítem "Despacho / Flete — ENTREGA EN LOCAL". Tampoco exige
  calcular el flete. Las dos casillas son excluyentes entre sí.
- FLETE OBLIGATORIO PARA EL PDF: no se puede generar el PDF de una cotización
  sin haber calculado y aplicado el flete (aunque el resultado sea $0). El
  sistema recuerda con un aviso pasar por la Calculadora de Flete. Excepciones:
  destino San Bernardo, "Flete por pagar" y "Entrega en local".
- PDF CLIENTE PARTICULAR: el flete aparece como un ítem aparte ("Despacho /
  Flete") con los precios de los productos sin el flete diluido. En entidad
  pública el flete sigue prorrateado dentro del precio de cada producto.
- PRODUCTOS SIN PESO: al crear una cotización, los ítems cuyo producto no
  tiene peso registrado se destacan en color violeta con el aviso "Producto
  sin peso registrado".
- PRODUCTO CON QUIEBRE DE STOCK (desde el 18-12-2026): al crear una
  cotización, si se elige un producto que Compras tiene con quiebre de stock
  declarado en Gestión de compras, la línea se pinta de NARANJA, con una
  franja a la izquierda y la advertencia «Producto con quiebre de stock»
  (cuándo se declaró, el motivo y la fecha estimada de reposición, si la
  hay). Arriba, en «Ítems», aparece cuántas líneas están así («N con quiebre
  de stock»). Es solo un aviso: no bloquea el guardado; conviene confirmar el
  plazo de entrega con Compras antes de comprometerlo. Desaparece cuando el
  quiebre se cierra (al despachar o al quitarlo en Gestión de compras). Por
  ahora el aviso está en «Nueva Cotización», no en el detalle de una
  cotización ya guardada.
- MEDIDAS Y PESO DE PRODUCTOS: solo se pueden editar en productos
  TRANSITORIOS (y en Pendiente Aprobación); en los Activos vienen del maestro
  y quedan de solo lectura.
- HISTORIAL DE LA COTIZACIÓN: en el detalle de cada cotización, el botón
  "Historial" abre una línea de tiempo con todos los hitos (creación,
  adjudicación, documentos, pagos, actividades y gestiones de cobranza). Los
  administradores ven además la pestaña «Acciones»: quién hizo qué y a qué
  hora (aprobaciones, cambios de estado, ediciones con el antes y el después,
  documentos cargados, editados o eliminados). Lo anterior al 27-10-2026 sale
  «según accesos»: dice quién guardó y cuándo, sin el detalle de qué cambió.
- SEGUNDO CONTACTO: las cotizaciones tipo licitación (entidad pública) tienen
  campos adicionales Nombre/Correo/Teléfono (contacto 2).
- FILTRO RUT: el listado de cotizaciones permite filtrar por RUT del cliente
  (sin importar el formato de puntos y guion).
- BANCO DEL PAGO: al registrar un pago en Seguimiento de Pagos (todas las
  formas salvo efectivo) se elige el banco receptor: Itaú o Santander.
- COBRANZA ESTILO GMAIL: en Cobranza → Historial de gestiones, cada correo
  enviado guarda su hilo de Gmail; "Ver conversación completa" muestra el
  correo enviado y TODAS las respuestas del cliente en la misma vista.
- EXPLORADOR DE PRECIOS INTERNO (/explorador-precios, solo admin): el mismo
  buscador del portal desde la plataforma. Cada tarjeta tiene «Crear producto»:
  lo crea como TRANSITORIO (sin SKU) con nombre, categoría y formato (marca,
  costo y listas opcionales), el link de la tienda en «link de referencia» y su
  imagen; «Simular» revisa sin crear. Si ya hay un producto con ese link (se
  compara sin ?srsltid, www ni barra final), la tarjeta dice «Ya creado» y
  enlaza a su ficha. En los resultados de nuestra web se revisa también el SKU:
  si existe en el catálogo está creado; si no, se crea CON ese SKU (Transitorio)
  y se enlaza en Bsale. El explorador del portal cliente no tiene ese botón.
- CARRITO DEL PORTAL: en el Explorador de Precios del portal cliente, el botón
  "Agregar" junta productos en "Mi pedido". Checkout en 2 pasos: primero se
  edita el carrito (cantidades, nota) y "Revisar pedido" abre el resumen
  formal (cliente, fecha, detalle con subtotales, total referencial y datos
  de contacto opcionales); recién "Confirmar y enviar pedido" lo despacha —
  nunca se envía directo. Llega al equipo como solicitud (campana + correo)
  con precio y tienda de referencia por producto. Cada producto del carrito
  acepta una OBSERVACION del cliente (tono, formato, marca) que el equipo ve
  en Pedidos del Portal y en el PDF del pedido. Las tarjetas del explorador
  muestran el chip "EN EL PEDIDO" con contador -/+ cuando el producto ya está
  en el carrito.
- TIENDAS DEL EXPLORADOR (mantenedor, solo admin): en Acceso Portal Clientes →
  pestaña "Tiendas del Explorador" se administran las páginas que consulta el
  buscador (agregar/editar/activar/ordenar). Se soportan tiendas Shopify,
  WooCommerce con API pública y Odoo; la de Amsodent es tipo "Web Amsodent"
  (su web propia desde octubre 2026: se lee el catálogo y cada ficha para el SKU
  real y las variantes); el botón "Probar conexión" valida el sitio
  con una búsqueda real antes de activarlo. Amsodent siempre va primera y no
  se puede desactivar. Requiere la migración 20260910_explorador_tiendas.
- SALDO OC: la pestaña de Despachos y Choferes se sacó el 8-12-2026. El
  saldo se ve en Trazabilidad → «Saldo por consumir» (neto de las OC −
  neto de sus guías).
- PEDIDOS DEL PORTAL (/pedidos-portal): bandeja interna con TODOS los pedidos
  generados desde el portal cliente, sin importar el origen (carrito del
  Explorador de Precios o Gestión de Stock). Muestra cliente, contacto,
  sucursal, ítems con referencias, nota y mensajes; permite cambiar estado,
  abrir la cotización vinculada o crear una nueva precargada desde el pedido.
  PRODUCTOS QUE NO ESTÁN CREADOS: en el detalle del pedido la columna
  «Catálogo» dice de cada producto si está en Productos («En catálogo»,
  «Transitorio» o «Temporal», con enlace a su ficha) o no. Un producto se
  reconoce por su SKU, por su nombre exacto o por su link; el código que trae
  un producto de otra casa dental es de esa tienda y no se compara con
  nuestros SKU.
  «CREAR TRANSITORIO» (desde el 19-11-2026, ventana corta): para un producto
  NUESTRO que no está en el catálogo. Se crea SOLO con lo que trae su página
  (nombre, marca, categoría, presentación, descripción, datos clave, foto, SKU
  y el precio de nuestra web como lista 1 neta); lo único que se pide es
  nombre, categoría y formato (viene «Unidad»). Ya NO exige ficha técnica,
  medidas, costo ni lista 2: se completan después en la ficha del producto.
  «Simular» revisa sin crear. Si la línea no trae link (lo pedido desde
  Gestión de Stock) primero se busca su página en nuestra web por SKU o por
  nombre; si no existe, se crea con lo que trae el pedido. El Explorador de
  Productos sigue creando transitorios con el formulario completo.
  «CREAR TEMPORAL» (desde el 19-11-2026): los productos de OTRA casa dental
  (hallazgos del Explorador en otra tienda) NO se crean como transitorios sino
  como producto «Temporal»: con el nombre, la marca, la descripción y la foto
  de su página, el link de esa tienda como referencia y su precio (sin IVA)
  como lista 1 de referencia. No llevan SKU, no se envían a Bsale ni al Sheet
  de precios y conservan costo y precio editables en su ficha. Con SKU pasan
  a Activo.
  COTIZAR CON ELLOS: «Crear cotización desde el pedido» lleva también los
  productos de otras casas dentales que YA están creados (temporales o del
  catálogo), enlazados a su producto; los no creados quedan fuera y el aviso
  dice cuántos. Si un producto no tiene precio en la lista del cliente, la
  línea entra con el precio de referencia del pedido (en neto) y una nota.
  PANEL «OTRAS CASAS DENTALES» (pestaña de Pedidos del Portal, desde el
  19-11-2026): métricas del % de productos pedidos por el portal que son de
  otras casas dentales (también en unidades, en monto de referencia y en
  pedidos que los traen), el reparto entre Amsodent / otras casas / inventario
  del cliente, la evolución por mes, de qué casas vienen, qué clientes los
  piden y los productos más repetidos (candidatos a incorporar al catálogo)
  con su casa, precio de referencia, si ya están creados y sus pedidos (un
  clic abre el pedido). Filtro por período. Cuenta todos los pedidos
  recibidos, también los cancelados: mide lo que se pide, no lo que se vende.
  ASOCIAR UNA COTIZACIÓN YA CREADA (desde el 12-11-2026): si la cotización se
  hizo por el listado y no desde el pedido, en el detalle del pedido el botón
  «Asociar una cotización ya creada» lista las cotizaciones de ESE cliente
  (mismo RUT) con número, fecha, estado, líneas, vendedor y total; se elige
  una y queda asociada como si se hubiera creado desde el pedido (el cliente
  la ve en su portal y le llega el correo de cotización lista). Si el pedido ya
  tiene cotización el botón dice «Cambiar cotización»: reemplaza la que tiene
  sin borrarla, queda en la bitácora y al cliente no se le manda correo. No
  se puede asociar la cotización de otro cliente (otro RUT) ni una que ya está
  en otro pedido; tampoco hay botón para dejar el pedido sin cotización. En
  Crear Cotización, si el borrador viene de un pedido, arriba aparece «Pedido
  del portal N° X» con «Desvincular»; «Limpiar Datos» también suelta el
  pedido, y el aviso al guardar dice si quedó asociada o no.
  Acceso: quien tiene Monitoreo Stock ve todos los pedidos. Desde nov 2026 el
  vendedor dueño de la cartera también entra (lo lleva el aviso del pedido) y
  ve solo los pedidos de los clientes de su cartera.
- FLUJO DEL PEDIDO DEL PORTAL (etapas, desde el 09-11-2026): Espera al cliente
  (solo el pedido que arma un asistente de la cuenta, hasta que el
  administrador lo aprueba con «Aprobar y enviar a Amsodent»; el que envía el
  administrador llega directo a Por revisar; mientras espera, Amsodent no
  puede rechazarlo ni marcarlo SOS) → Por revisar
  (nadie de Amsodent ha actuado) → En revisión (no hay botón «Tomar el
  pedido»: queda a nombre de quien hace la primera acción; crear la cotización
  desde el pedido la vincula, deja el pedido En revisión y avisa al cliente.
  Desde el 09-11-2026 no existe la etapa «Cotización enviada» ni el botón
  «Validar cotización» del cliente: la acepta pagando, o la cambia con
  «Modificar pedido») → Por pagar («Validar existencias y enviar link de pago»:
  precios NETOS sugeridos desde la cotización vinculada, la oferta o el precio
  de lista; el link cobra el total con IVA) →
  Pagado (Webpay o crédito; 48-72 hrs para despachar). CAMPANA DEL PORTAL
  (desde el 09-11-2026): el cliente ve una campana en la barra superior y,
  arriba del Resumen, «Pendientes de tu parte» (pagar, responder observación,
  aprobar el pedido de un asistente, mensajes nuestros sin
  leer; salen del estado de sus pedidos) y «Novedades» (lo que hizo Amsodent,
  con leído / no leído); tocar un aviso lo lleva al pedido. PAGO POR WEBPAY
  (desde el 09-11-2026): el cliente paga en la página de pago de Amsodent en
  webpay.cl (link fijo, escribe él el monto) y presiona «Confirmar pago» en
  el portal; el pedido sigue «Por pagar» con la marca «Pago informado» y avisa al
  equipo. Quien lo ve en el portal de Transbank presiona «Registrar pago
  recibido» (monto, código de autorización y nota opcionales) y el pedido
  queda Pagado, con aviso al cliente por portal y correo. Paradas y salidas:
  «Observado» («Observar al cliente»: el texto llega al portal, al hilo y por
  correo; el cliente responde «Continuar con el pedido» o lo modifica);
  «Rechazado» («Rechazar», con motivo que el cliente lee; el estado comercial
  pasa a Cancelada); «Volver atrás» deshace la etapa actual. Cancelar el
  estado comercial cierra la etapa y volver a Pendiente la reabre. Avisos al
  equipo (campana + ventana flotante): pedido aprobado, cotización aceptada por
  el cliente, observación respondida, pago, SOS. En el portal el cliente ve la
  etapa con quién revisa, la observación pendiente arriba del Resumen, y el
  link de pago del correo (?pagar=ID) abre Mis cotizaciones en ese pedido.
  KPI «Primera respuesta» (primera acción de Amsodent: cotizar, observar o
  validar; meta 24 h) y filtro por etapa en la bandeja.
- CORREO ALTERNO: en Usuarios, cada persona puede tener una segunda casilla
  asociada (profiles.email_alterno); la plataforma reconoce ambos correos
  como el mismo usuario (ej: Jeremías con jer.consorcio@gmail.com y
  jer.alarcon@amsodentmedical.cl).
- CAMBIAR CORREO DE ACCESO (Usuarios → Editar usuario): el admin puede
  reemplazar el correo con el que entra un usuario; se cambia en Supabase Auth
  y en profiles, la contraseña no cambia y no puede quedar vacío. Al cambiarlo
  se ofrece conservar el correo anterior como alterno para que el historial
  (ventas, bitácora, marcajes) siga apareciendo a su nombre; las oficinas de
  marcaje y la ficha de RRHH se re-vinculan solas al correo nuevo.
- MAILING DE COMUNIDAD, PLANTILLAS Y APERTURAS (desde 26-11-2026): en Comunidad →
  Mailing, paso «2. Qué se envía», hay una galería: «Correo simple» y seis
  plantillas (Presentación de la plataforma, Presentación de productos nuevos,
  Lanzamiento de marca, Invitación a workshop, Invitación a hands-on, Campaña
  de descuentos). Cada una propone el asunto y trae sus campos (fecha, hora,
  lugar, cupos y link de inscripción; productos con precio e imagen por URL;
  oferta, vigencia y código). «Presentación de la plataforma» admite además
  hasta 6 VIDEOS (desde el 22-12-2026, opcionales): de cada uno, link (YouTube,
  Vimeo, Drive…), título, descripción, portada (se busca sola al pegar el link;
  Instagram, Facebook y TikTok no la entregan: ahí se usa «Subir imagen», y un
  video de Drive debe estar compartido con «Cualquier persona con el enlace»; si no hay, va una de Amsodent) y su
  botón con texto, color y estilo propios; el correo muestra la portada y el
  botón que abre el video. La vista previa se actualiza al escribir; luego
  Simular → Enviarme una prueba → Enviar. APERTURAS: en «Envíos» cada correo
  muestra cuántas personas lo abrieron y el %; al desplegarlo, quién, cuándo y
  cuántas veces. Quien envió recibe UN aviso en la campana por envío, que se
  pone al día; ya leído, llega otro solo al pasar 25 %, 50 % o 75 %. La
  apertura es aproximada (imágenes bloqueadas no cuentan; Gmail y Apple Mail
  pueden cargarlas solos).
- POSTVENTA (/postventa, menú Post venta, desde 26-11-2026; permiso «postventa»:
  por defecto ventas, jefaturas y contabilidad; con perfil de permisos hay que
  marcarlo): reclamos de clientes en 8 categorías (productos en mal estado,
  fecha de vencimiento, producto no corresponde, faltan cantidades, sobran
  cantidades, cambio a petición del cliente, gestión de apelación de multa,
  otros). «Nueva solicitud»: cliente, cotización, factura o guía afectada,
  «Asunto» (así se llama desde el 18-12-2026 el campo de la categoría en esa
  ventana; en el filtro y en el detalle sigue «Categoría»), descripción y
  productos. Queda «Ingresada» y avisa en la campana
  al vendedor responsable (el de la cotización o el asignado al cliente).
  Desde el 11-12-2026 quien registra la solicitud puede cambiar el responsable
  en «Vendedor responsable» (por defecto viene el propuesto); antes solo un
  administrador. Cambiarlo después, en el detalle, sigue siendo de
  administración.
  ASUNTO «QUIEBRE DE STOCK» (desde el 18-12-2026; interno como «Cierre
  forzado»: el portal del cliente no lo ofrece): al elegirlo en «Nueva
  solicitud» se abre, bajo el campo, la lista de productos con quiebre de
  stock declarado en Gestión de compras (SKU, desde cuándo, motivo y fecha
  estimada de reposición). Se marcan uno o varios (buscador y «Marcar
  todos») y, opcionalmente, la cantidad afectada; quedan como productos
  afectados de la solicitud junto a los marcados de la cotización o
  agregados a mano (hasta 50 en total, sin repetir). Si no hay quiebres
  declarados la lista lo dice y el producto se agrega a mano.
  Gestión: «Tomar» (pasa a «En gestión»), comentarios y tres acciones:
  emisión de nota de crédito, de otra factura o de guía de despacho, que abren
  la ventana de emisión habitual (simular → emitir) y dejan el documento
  asociado; también se puede asociar después. Cierre: «Resolver» o «Rechazar»
  con motivo; se puede reabrir. Cada uno ve las suyas; admin y «Ver todas las
  cotizaciones» ven todas. PORTAL: el cliente envía solicitudes desde la
  pestaña «Postventa» de /portal-cliente y ve su estado, los documentos
  emitidos y los comentarios marcados «Visible para el cliente»; la sección se
  apaga por cliente en Acceso Portal Clientes → «Módulos». Requiere la
  migración 20261126_postventa.sql.
  DESDE EL 3-12-2026: novena categoría «Cambio de producto»; los documentos
  afectados incluyen las órdenes de compra de la cotización; filtro por rango
  de fechas de ingreso; al asignar responsable le salta una ventana emergente
  (además de la campana) y quien levantó el ticket recibe una ventana emergente
  con cada avance (toma, acción, comentario, resolución, rechazo, reapertura);
  el Detalle de la cotización tiene la pestaña «Postventa» con la historia de
  esa cotización; Gestión de compras levanta tickets («Ticket de postventa»); el
  perfil «Sala Ventas» ve y edita productos y levanta tickets de postventa
  (migración 20261203_perfil_sala_ventas.sql). Requiere además
  20261203_postventa_mejoras.sql.
- TRAZABILIDAD, BUSCAR POR N° DE GUÍA (desde el 28-11-2026): junto a «N° Orden
  de Compra» y «N° Factura» hay un campo «N° Guía de Despacho». Los tres
  muestran las cotizaciones que tienen un documento con ese número o parte de
  él; si se llena más de uno deben cumplirse todos. Mientras se busca por
  número no se aplican los botones de «Filtrar por documentos»; período,
  estado de ciclo, cliente y vendedor sí. La cotización encontrada se muestra
  completa (todas sus guías y facturas). «Limpiar filtros» también lo borra.
- CAMBIOS DEL 26-11-2026 (lote de 16 puntos):
  · TRAZABILIDAD, QUÉ FALTA FACTURAR: en «Filtrar por documentos», «OC» + «Guía»
    marcados y «Factura» sin marcar muestra SOLO las guías sin factura (lo
    pendiente por facturar, ciclos abiertos); no trae las ya facturadas ni las
    abiertas solo por saldo. ENTREGA PARCIAL: en «Estado de ciclo», la opción
    «Entrega parcial (OC con saldo)» muestra las órdenes de compra con al
    menos una guía y saldo por entregar (OC − guías), con o sin factura
    pendiente.
  · ASIGNACIÓN DE CARTERA: el listado «Vendedor asignado» (Asignación de
    cartera, Crear y Editar cliente) ya NO muestra administradores; solo los
    vendedores cuyo canal en Metas vende a particulares. Los clientes que ya
    tenían un administrador asignado lo conservan hasta reasignarlos.
  · ÓRDENES DE COMPRA: el SKU de cada línea es texto libre (sirve el código del
    proveedor); si calza con un SKU del catálogo y la línea no tiene
    descripción, al salir del campo se completan descripción y costo. «Valor
    Unitario» sin flechitas.
  · RECEPCIÓN DE STOCK: lote y vencimiento son OPCIONALES (sin ellos la línea
    entra igual, pero no queda como lote elegible en las guías; la simulación
    avisa). Lectura con pistola: Enter en el buscador o botón «Pistolear»
    (cada lectura agrega el producto o le suma una unidad; busca por código de
    barras, SKU o SKU Marca exacto). Pestaña nueva «Otras casas dentales»: el panel de
    Pedidos del Portal, solo consulta, para quien tiene «Recepción de stock».
  · VENTA DIRECTA / GUÍA LIBRE: mismo lector de código de barras («Pistolear»
    y Enter en el buscador de productos).
  · ACTUALIZACIÓN DE PRECIOS → «Costos por confirmar»: al confirmar un alza
    como «Definitiva» la ventana deja cambiar además Lista 1 y Lista 2 (netos);
    «Mantener el margen» sube cada lista en la proporción del costo y se ve el
    margen resultante. Sin tocarlas, las listas no cambian.
  · OBSERVACIÓN DE DOCUMENTOS: el comentario interno se puede escribir al
    CREAR el documento (campo «Observación interna» al cargar una orden de
    compra, guía o factura, y en las ventanas de emisión de guía, factura y
    boleta). No va a Bsale ni cambia la simulación. Trazabilidad tiene la
    columna «Observación» con las de la OC, guías y facturas de cada
    cotización (clic para leer o editar) y la OC tiene su globo de comentario.
  · SESIÓN: a los 30 minutos sin actividad la sesión se cierra pero la
    pantalla NO se pierde: aparece la ventana «Tu sesión se cerró», que pide la
    contraseña de la misma cuenta y deja todo como estaba. La actividad se
    comparte entre pestañas del mismo navegador. «Entrar con otra cuenta o con
    Google» va al inicio de sesión (ahí sí se pierde lo no guardado). «Cerrar
    sesión» a propósito sale directo.
  · PRODUCTOS SOLO LECTURA: permiso «Productos: solo ver el catálogo»
    (productos_ver, grupo Comercial de los perfiles): ve el listado, precios de
    lista y fichas técnicas, sin crear, editar, cargar ni eliminar. Se marca
    SIN «Productos». Lo tiene el perfil «Sala Ventas».
- MIS NOTAS / POST-IT (desde el 27-11-2026, para todo el equipo): en el borde
  derecho de cualquier pantalla asoma la pestaña amarilla «Notas»; un clic o
  Alt + N abre el tablero de notas adhesivas (no bloquea la pantalla; se cierra
  con la pestaña, la X, Esc o Alt + N). Son PERSONALES: cada quien ve solo las
  suyas, ni el administrador ve las de otro; se guardan solas en el servidor
  (tope 200 notas de 2.000 caracteres). No es un módulo del menú ni tiene
  permiso.
  · Crear: los tacos de «Saca una nota» (un color cada uno: amarillo, rosa,
    menta, celeste, lila, naranja, turquesa, blanco, grafito).
  · Editar: clic en el texto. Barra de estilos: color, papel (liso, líneas,
    cuadros, puntos), letra (normal, manuscrita, marcador, máquina) y pegado
    (cinta, chinche, clip, nada). «Listo», Esc, Ctrl + Enter o clic fuera.
  · Casillas: botón «Casilla» o escribir «[ ] » al inicio de la línea; se
    marcan con un clic sin editar y el pie muestra el avance.
  · Estrella = destacar (queda arriba). Se reordena arrastrando desde la
    franja superior de la nota (sin filtros activos).
  · «Anclar aquí» asocia la nota a la pantalla actual: al volver a esa
    pantalla la pestaña late con la cantidad; filtro «Esta pantalla».
  · «Despegar» deja la nota pegada sobre la pantalla en todas las vistas; se
    arrastra y vuelve con «Devolver al tablero» / «Traer al tablero».
  · Recordatorios (desde el 3-12-2026): al editar, la fila «Avisar» pone fecha y
    hora (atajos: en 10 min, en 1 hora, hoy 18:00, mañana 9:00, lunes 9:00).
    Al llegar la hora salta un aviso arriba a la derecha con «Listo»,
    «Posponer» y «Ver la nota», y la pestaña late en rojo. Chip
    «Recordatorios» para filtrar. El aviso lo levanta la pantalla: solo con la
    plataforma abierta (los vencidos salen al volver a entrar); no llega por
    correo ni a la campana.
  · Más estilos (desde el 3-12-2026): colores lima, coral y arena; tinta (la del
    papel, negra, azul, roja, verde, morada); tamaño «Ancha»; sello en la
    esquina (importante, urgente, idea, llamar, dinero, listo, pregunta,
    cliente, fecha). Requiere la migración 20261203_notas_mejoras.sql.
  · Eliminar ofrece «Deshacer». La paleta cambia el fondo del tablero (corcho,
    pizarra, cuadriculado, claro) y las flechas lo amplían.
  · «Sin guardar» = no llegó al servidor (sin red o sesión bloqueada): no se
    pierde, «Reintentar» en el pie del tablero. Si el tablero dice que falta
    la migración 20261127_notas_adhesivas.sql, hay que aplicarla en Supabase.
- ADORNOS NAVIDEÑOS (desde el 03-12-2026, para todo el equipo): del 1 de
  diciembre al 6 de enero la plataforma y la pantalla de ingreso se adornan
  solas y el 7 de enero se retiran solas. Es solo decoración: no cambia datos,
  no recibe clics y no sale en impresiones ni en los PDF. Por defecto vienen en
  intensidad «Normal», sobria y pensada para trabajar sin estorbo: nieve suave
  (puntos chicos), guirnalda de pino con luces y moños en el borde de arriba
  (la pantalla baja solo 8 px), otra bajo el logo del menú, gorro en el logo y
  en la foto del usuario y acebo junto al título de cada pantalla. Nada cruza
  ni tapa el contenido.
  · Arriba del menú lateral hay una tarjeta verde con la cuenta regresiva
    («Faltan para Navidad: 21 días 11 h 58 min»; pasada la Navidad, para el
    Año Nuevo). El botón de perillas de esa tarjeta abre un panel chico con:
    «Intensidad» (Normal / Máxima), «Nieve» (Sin nieve / Suave / Nevazón),
    «Luces» (Apagadas / Titilar / Carrera / Latido / Fijas), el interruptor
    «Gorros y detalles» y los botones «Sacudir» (una ráfaga de nieve de unos
    segundos; también al hacer clic en el arbolito) y «Apagar». Con el menú
    contraído, la tarjeta es una ficha con el arbolito y el clic abre ese
    mismo panel.
  · «Máxima» es la versión recargada, para quien la quiera: guirnalda grande
    con colgantes que se mecen (la pantalla baja 38 px), la tarjeta pasa a ser
    una escena nocturna con la cuenta en vivo hasta los segundos, aparece un
    paisaje nevado al pie de cada pantalla (cabaña, pinos y la mascota: un
    diente con gorro y bufanda) y un trineo cruza la pantalla a poco de entrar
    y cada unos 4 minutos (en esa intensidad el panel suma el botón
    «Trineo»). La «Nevazón» agrega cristales grandes que pasan por encima del
    contenido.
  · Si molestan para trabajar: intensidad «Normal», «Sin nieve», luces
    «Apagadas» (la pantalla vuelve a su altura normal) o «Apagar». Apagados
    queda una franja «Adornos navideños apagados · Encender» en el mismo
    lugar.
  · Si se ven quietos y sin nieve: el equipo tiene las animaciones apagadas
    (Windows: Configuración > Accesibilidad > Efectos visuales > Efectos de
    animación). En ese caso el panel muestra «Animar igual»; al activarlo se
    animan igual.
  · El ajuste es de cada persona y de cada navegador (no se guarda en el
    servidor): en otro computador parte con los valores iniciales (intensidad
    Normal, nieve suave, luces titilando).
  · Portal del cliente (/portal-cliente, desde el 04-12-2026): también se
    adorna en esas fechas, pero siempre en intensidad «Normal», porque es lo
    que ve el cliente: nieve suave, guirnalda de pino bajo la barra de arriba
    (se va al bajar la página; no tapa nada), gorro en el logo y en el círculo
    con las iniciales del cliente, nieve posada en el pie y, en la barra, una
    ficha «¡Felices fiestas! Faltan N días para Navidad» que abre el panel de
    adornos sin «Intensidad» (Nieve, Luces, Gorros y detalles, Sacudir,
    Apagar). En la pantalla de ingreso del portal: guirnalda arriba, el mismo
    saludo bajo el logo y cerros con pinos al pie. Si el cliente los apaga,
    queda un copo en la barra para volver a encenderlos.
- LOTE DEL 8-12-2026 (lo que cambió):
  · CAMPAÑAS DE COMUNIDAD: el flujo de campaña tiene RUTA configurable al
    crearlo (Mailing → WhatsApp → Llamada, Mailing → Llamada → WhatsApp,
    Mailing → WhatsApp, Mailing → Llamada, solo Mailing, WhatsApp → Llamada,
    Llamada → WhatsApp, solo WhatsApp o solo Llamada). Mailing, si está, va
    primero; sin Mailing los contactos parten en el primer paso. El último
    paso cierra «Sin respuesta»; «No contesta» en una Llamada que no es la
    última pasa al paso siguiente. La ruta no se cambia después. Todo envío de
    correo (mailing, prueba, Comunicaciones, correo de sorteos) pide
    confirmación. Casilla «Correos personalizados» en el mailing: marcada,
    saludo con el nombre de cada persona (si el mensaje no usa {nombre} se
    agrega «Hola {nombre}:»); desmarcada, el mismo correo para todos.
    CORREOS AGREGADOS: en «1. Para quién» se pueden escribir correos de gente
    que no está en la comunidad (coma o uno por línea; «Nombre <correo>» para
    el saludo). Se suman al público elegido sin repetir, o van solos con «Solo
    los correos que escribo». Las bajas se respetan; un correo mal escrito
    bloquea la simulación hasta corregirlo.
  · RECEPCIÓN DE STOCK: el lápiz de la columna «Documento» corrige tipo, número
    y fecha del documento (queda «Corregido» con historial; Bsale no cambia).
  · POSTVENTA: «Tomar» deja como responsable a quien toma. Barra de novedades
    (asignadas, comentarios y avances nuevos) con «Ver solo esas» y marca por
    fila que se borra al abrirla. Al levantar una solicitud, solo cotizaciones
    adjudicadas. Nueva categoría interna «Cierre forzado» (no en el portal).
  · MERCADO PÚBLICO: una cotización que MP da por perdida queda «Perdida» con
    motivo automático: «Precio» si el ganador ofertó menos; si no, «Otro» con
    «Adjudicada a … según Mercado Público» y los montos.
  · CALENDARIOS: los campos de fecha, fecha y hora, hora y mes de toda la
    plataforma usan el calendario propio (no el del navegador).
  · ACTUALIZACIÓN DE PRECIOS: el filtro de marca es de selección múltiple y
    se puede escribir para buscar.
  · GESTIÓN DE COMPRAS: «Consolidado Compras» → botón «PDF» de cada pedido
    (solicitud de compra con los datos del proveedor y productos y cantidades,
    sin precios). La pestaña «Cotizaciones» ya no muestra las de clientes
    particulares (no se borraron). Filtro «Orden de compra»: con OC, sin OC o
    ambas. Botón de ticket de postventa en cada fila.
  · TRAZABILIDAD: «Saldo por consumir» = neto de las OC − neto de sus guías
    (del 8 al 10-12-2026 fue cotización − guías; volvió a OC − guías). En cotizaciones de cliente particular ya no está «Emitir factura»:
    solo «Emitir Boleta/Factura».
  · PORTAL DEL CLIENTE: una acción en un módulo (p. ej. recepcionar una
    factura) ya no recarga todo el portal, solo ese módulo.
  · CLIENTES: al crear un cliente el giro es obligatorio, de 6 caracteres o
    más.
- LOTE DEL 10-12-2026 (lo que cambió):
  · CLIENTES: al crear Y al editar un cliente el giro es obligatorio y cada
    giro debe tener 10 caracteres o más (un giro antiguo más corto hay que
    reemplazarlo para poder guardar).
  · MAILING / CAMPAÑAS: todo mailing y campaña (y su prueba) sale siempre
    desde contacto@amsodentmedical.cl, y «Responder» también va a contacto@
    (antes iba a quien lo envió). La plataforma revisa contacto@ cada 10
    minutos (y el correo de quien envió el mailing, por las respuestas de
    envíos anteriores) y deja «Respondió» en el flujo de campaña a quien
    contestó el correo después de recibirlo, con «Respondió el correo» en su
    historial y un aviso en la campana para quien creó la campaña; las
    respuestas automáticas (fuera de oficina) no cuentan. El botón «Revisar
    respuestas» de la campaña lo hace al instante y dice si el buzón no se
    pudo leer y por qué. «Respondió» se puede seguir marcando a mano.
    En «Presentación de productos nuevos» cada producto tiene «Precio normal»
    (sale tachado) y «Precio oferta» (destacado).
  · POSTVENTA: marca roja de ACCIÓN PENDIENTE por solicitud abierta: «Por
    tomar» (eres el responsable y no la tomas) o «Te toca responder» (lo
    último fue un comentario de otra persona; para responsable y creador). No
    se borra al abrir: sigue hasta que actúes. El menú lateral muestra en
    «Postventa» cuántas tienen novedades o algo pendiente. «Despacho Post
    Venta» en el detalle de una solicitud abierta pide un despacho nuevo sobre
    una guía de la cotización, con nota: queda «Por despachar» en Despachos y
    Choferes, marcado Post Venta con el N° de solicitud. También al registrar
    la solicitud: si el documento afectado es una guía de despacho, la casilla
    «Requiere despacho Post Venta» (con nota) lo pide al mismo tiempo. Se elige
    el tipo de despacho: «Despacho interno» (chofer propio, va a «Por
    despachar») o Starken, Blue Express, entrega inmediata u otro, con su N° de
    seguimiento (no pasan por choferes; el N° se puede agregar después en la
    lista de despachos de la solicitud).
    ARCHIVOS ADJUNTOS (10-12-2026): al registrar la solicitud y en cada
    comentario, «Adjuntar archivos»: hasta 5 de 10 MB (fotos, PDF, Excel, Word
    o video corto); con archivos el comentario puede ir sin texto. Se ven bajo
    la descripción del reclamo o bajo su comentario; fotos, PDF y videos se
    abren en una pestaña, el resto se descarga. En el portal el cliente adjunta
    al enviar la solicitud y ve los suyos y los de comentarios visibles para
    él. Migración 20261212_postventa_adjuntos.sql (bucket privado «postventa»).
  · GESTIÓN DE COMPRAS: en «Por comprar», «Ticket postventa» por producto (si
    está en varias cotizaciones se elige cuál); el ticket queda a cargo de
    quien CREÓ la cotización, con el producto marcado. «Consolidado Compras»
    tiene UNA FILA POR PEDIDO (producto × cotización), con «PDF» y
    «Pedido Gestionado» (sale de la lista; «Ver gestionados» / «Deshacer»).
    Desde el 14-12-2026 el pedido queda registrado al aparecer y SOLO sale con
    «Pedido Gestionado»: si llega stock o se despacha antes, sigue en la lista
    con la etiqueta «Ya sin faltante» y la última cantidad que faltaba.
    «sin costo · poner» abre Actualización de precios en ese producto.
    «Por comprar» (y con él el Consolidado y los KPIs de compra) ya no trae
    nada de las cotizaciones de clientes particulares: solo lo que falta para
    entidades públicas. Las particulares siguen tomando stock en el reparto y
    se ven en Trazabilidad. Se retiró el filtro «Entidad».
  · ACTUALIZACIÓN DE PRECIOS: «× Limpiar» en el filtro de marca. Tras guardar
    un cambio de precio o costo (o resolver un alza Definitiva/Momentánea)
    aparece «Simular en cotizaciones»: lista las cotizaciones abiertas que
    cambiarían (En espera o Pendiente de aprobación, sin documentos y, si son
    de Mercado Público, con el cierre abierto), línea por línea, y las que
    quedan fuera con su motivo; «Actualizar» aplica solo las marcadas y queda
    en el historial de acciones. Solo cambia precios que eran el de lista
    anterior (no los manuales ni de campaña) y costos que eran el anterior o
    estaban vacíos.
    AVISO PREVIO (desde el 17-12-2026): ANTES de guardar, la confirmación
    («Simulación del cambio de precios», «Alza definitiva» o «Alza
    momentánea») muestra el recuadro «Esta modificación afectará el margen de
    las siguientes cotizaciones», con cada cotización abierta que cambiaría
    (N°, cliente, estado, vendedor) y su margen antes → después; en rojo las
    que caerían bajo el 20 %. No son todas las que tienen el producto: son las
    mismas que después se pueden actualizar; las demás se cuentan en una
    línea aparte. El botón de confirmar espera a que la lista cargue. Si la
    lista nombra alguna, al confirmar se abre sola la ventana para elegir
    cuáles actualizar (las cotizaciones nunca cambian solas). Se revisan las
    abiertas del período elegido en esa ventana (90 días por defecto). Sin
    «Ver el costo de los productos» el recuadro muestra el neto en vez del
    margen.
    ALZA DE COSTO: ADJUDICADAS Y ASOCIAR A MANO (desde el 18-12-2026), igual
    para el alza MOMENTÁNEA y la DEFINITIVA: tanto el aviso previo de la
    confirmación como la ventana «Llevar los cambios a las cotizaciones» traen
    SOLO las cotizaciones adjudicadas en los últimos 30 días (por fecha de
    adjudicación) que tienen el producto. Las abiertas (En espera, Pendiente
    de aprobación) NO entran en un alza de costo: solo se ofrecen cuando el
    cambio se guarda desde la grilla de precios. A las adjudicadas SOLO se les
    cambia el costo de la línea —y con él el margen de la cotización—; el
    precio vendido y los totales no se tocan, tengan o no OC, guía o factura;
    llegan SIN marcar y se eligen todas («Marcar todas») o algunas. La ventana
    se abre SIEMPRE al confirmar el alza, aunque no haya adjudicadas
    recientes, y trae «Asociar otra cotización»: buscador por número, código
    de Mercado Público o cliente para sumar cualquiera que la búsqueda no
    trajo (adjudicada hace más de 30 días, en otro estado…); queda marcada, se
    le cambia el costo del producto aunque la línea tuviera otro y, si no
    tiene el producto, lo dice y se puede quitar. En el alza momentánea el
    costo del producto en la lista de precios NO cambia: solo cambian las
    cotizaciones elegidas. Cada cotización cambiada queda en su historial de
    acciones.
  · PRODUCTOS: «Simular» antes de la carga masiva: qué se crea, qué se
    actualiza (antes → después), qué no se carga y por qué (SKU repetido,
    nuevo sin nombre, números inválidos o negativos…) y avisos; «Cargar» solo
    con la simulación del mismo archivo.
  · CAMPAÑAS DE MARGEN: el formulario lista los productos de la selección
    (stock, precio de lista y con campaña). Casilla «Ofertar aunque no haya
    stock» con tres modos: «Hasta agotar stock», «Número fijo límite» (tope
    por producto) y «Vender aunque no tenga stock». Las campañas antiguas
    siguen igual (con tope → límite fijo; sin tope → vender sin stock).
  · PROVEEDORES: varias direcciones por proveedor, con una principal (la que
    usan la OC y el PDF de solicitud de compra).
  · DESPACHOS Y CHOFERES: la nota del viaje se ve en las paradas de la ruta;
    «Exportar PDF» de la ruta en orden (desde el 17-12-2026 sin la columna
    «Estado» y con «Detalle del pedido»: cajas, detalle de la carga y, en los
    despachos, los productos y cantidades de la guía; si la guía no se puede
    leer, los de la cotización, indicándolo; desde el 18-12-2026 el encabezado
    de cada pedido —pedido de compra, guía o cotización— es un enlace «ver
    PDF» que abre una página con sus productos y descarga el PDF de ese
    pedido: funciona sin iniciar sesión, es propio de cada parada y vence a
    los 30 días, tras lo cual hay que exportar de nuevo el PDF de la ruta; las
    paradas sin productos no llevan enlace); proveedor (y cuál de sus direcciones)
    en viaje libre y retiro; «Otro despacho» suma más de un despacho a la
    misma guía, con nota y casilla «Post Venta».
  · FLETES: «Quitar fila» saca una cotización de la Conciliación (reversible
    con «Ver quitadas» → «Restaurar»); «Eliminar» borra un cobro de «Sin
    match».
  · TRAZABILIDAD: el botón dice «Emitir Boleta / Factura»; el N° de envío de
    «Tracking Envío» se ve completo en una línea.
  · MERCADO PÚBLICO: la lectura automática de estados revisa también las
    VERSIONES de una cotización (…-COT26-1, -2…): cada una se resuelve con su
    propia oferta (ganamos y no tiene hijas → Adjudicada; con hijas → ver
    COTIZACIONES CON HIJAS en el paso 4 del ciclo; ganó otro → Perdida con motivo «Precio» u «Otro: Adjudicada a … (Mercado
    Público)»; desierta/revocada/cancelada → Descartada, «Otro Motivo»). El
    robot ya no se detiene todo el día por un aviso de «cuota agotada»: espera
    30 minutos y vuelve a intentar.
- Si un módulo muestra "Falta aplicar la migración X": el admin debe ejecutar
  ese archivo SQL en Supabase (carpeta supabase/migrations).
`;
