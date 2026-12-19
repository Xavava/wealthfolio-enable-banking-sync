# Changelog

## [1.18.1] - 2026-12-19

### Removed

- El add-on ya no indica al banco que estás delante. No servía: BBVA y Sabadell contaron esas
  consultas igual que las demás, aunque la documentación de Enable Banking dice que no gastan el
  límite. Los bancos suelen fijarse en la dirección IP, que el add-on no manda. Dejan de enviarse el nombre
  del navegador o aplicación y el idioma.

### Fixed

- «Consultas de hoy» vuelve a contar todas las lecturas. En la 1.18.0 se quedaba corto y el banco
  daba el error de límite antes de llegar a 4.

## [1.18.0] - 2026-12-19

### Added

- Al sincronizar o actualizar saldos, el add-on indica al banco que estás delante. Según Enable
  Banking, esas consultas no gastan el límite de unas 4 al día. Manda solo el nombre de tu navegador
  o aplicación y tu idioma. Si el banco exige otro dato, como tu dirección IP, no manda ninguno y el
  límite sigue como hasta ahora. *Bancos conectados* dice cuál es el caso de cada banco.
- Los avisos que solo salen una vez (un nombre que no llegó en 14 días, una descripción que se deja
  como la cambiaste, un movimiento que ya no se volverá a consultar) se quedan en *Sincronización*
  hasta que los cierras. Antes los borraba la sincronización siguiente.
- Si la lista de bancos de un país no carga, sea cual sea, se puede escribir el nombre del banco a
  mano.
- No hay permisos ni hosts nuevos.

### Changed

- La lista de bancos se pide, en todos los países, solo con los que dan acceso a cuentas de
  particulares. Wealthfolio no admite respuestas de más de 2 MB y, entera, la lista de algún país
  con muchos bancos no cargaba.

### Fixed

- Dos personas con su propio acceso al mismo banco ya pueden conectarlo las dos. Antes, la segunda
  conexión borraba la primera y cerraba su consentimiento. Una cuenta que está en las dos se
  sincroniza solo en una.
- Si al renovar entras en el banco con otro usuario, la conexión que ibas a renovar no se toca,
  aunque los dos tengáis una cuenta conjunta.

## [1.17.0] - 2026-12-19

### Added

- Si falta marcar `api.enablebanking.com` en «Hosts de red», el add-on lo dice arriba del todo al
  abrirlo, con los pasos para arreglarlo, y no deja sincronizar hasta entonces: así no cambia el
  último resultado por errores.
- Al elegir la cuenta de destino de una cuenta que aún no se ha sincronizado, propone la fecha de
  inicio: el día siguiente al último movimiento de esa cuenta que no importó el add-on (un CSV, a
  mano…). La fecha la confirmas tú. Usa `activities.search`, que ya tenía; no hay permisos ni hosts
  nuevos.

### Changed

- Los errores de Enable Banking y del banco se explican en tu idioma, con qué hacer. El texto
  original va al final, como detalle.
  - Si el banco no responde, dice que suele ser pasajero.
  - Si el banco ha cerrado el consentimiento antes de tiempo, pide renovarlo. Antes mandaba revisar
    la clave.
  - Una conexión a internet que falla ya no se confunde con la casilla sin marcar.
- Al autorizar un banco se piden 5 minutos menos de consentimiento, por si el reloj del ordenador va
  adelantado: Enable Banking no admite más del máximo del banco.

### Fixed

- Lo que cambies en «Bancos conectados» mientras sincroniza (cuenta de destino, fecha de inicio,
  desconectar o renovar) ya no se pierde al terminar.

## [1.16.0] - 2026-12-19

**Necesita Wealthfolio 3.14.0 o superior.** Con la 3.13.1, sigue con la 1.15.0.

### Changed

- El texto del banco (nombre y concepto) va en la descripción del movimiento, el campo nuevo de
  Wealthfolio 3.14.0. La nota queda vacía, para ti: el add-on ya no escribe en ella. Las reglas de
  categorías y el buscador también miran la descripción.
- El nombre del comercio, ordenante o beneficiario que llega más tarde se pone en la descripción.
  Escribir una nota en esos 14 días ya no lo impide: las dos cosas se conservan. Si cambias la
  descripción, se deja como está.
- Lo ya importado se queda como está. Solo cuando llega el nombre de un movimiento importado con la
  1.15.0 o anterior se quita de su nota la copia del texto del banco, para que no quede el viejo.

### Added

- En los metadatos de los movimientos nuevos se guardan también la fecha de la operación
  (`transactionDate`), el saldo posterior (`balanceAfter`) y el número de referencia
  (`referenceNumber`), si el banco los manda. Wealthfolio no tiene dónde mostrarlos.
- No hay permisos ni hosts nuevos.

### Fixed

- Con la 1.15.0 en Wealthfolio 3.14.0, el nombre que llegaba más tarde se escribía en la nota y las
  listas seguían enseñando la descripción sin él.

## [1.15.0] - 2026-12-16

### Changed

- El informe cuenta aparte los traspasos entre tus cuentas que esperan el nombre del comercio,
  ordenante o beneficiario:
  - mientras esperan: «8 movimiento(s) y 13 traspaso(s) todavía sin el nombre…»;
  - al acabar los 14 días sin nombre, una línea para los movimientos y otra para los traspasos,
    cada una con su lista. Los redondeos ya no ocupan la lista de los demás.
- Cuenta como traspaso lo que lo es en Wealthfolio en ese momento, también lo que hayas convertido
  después. Para saberlo lee la cuenta en Wealthfolio, una vez por sincronización y solo si hay algo
  en espera que no se acabe de importar. No pide nada al banco. Si no puede leerla, los cuenta con
  el resto.
- No hay permisos ni hosts nuevos: usa `activities.search`, que ya tenía.

## [1.14.0] - 2026-12-15

### Changed

- Los movimientos que entran como traspaso entre tus cuentas también esperan el nombre del
  comercio, ordenante o beneficiario. Un traspaso leído a los pocos minutos de hacerse puede llegar
  sin él, y antes se quedaba así.
- Algunos traspasos no lo reciben nunca, como los redondeos. Al acabar los 14 días se avisa de ellos
  como del resto, así que el aviso de «sin nombre» saldrá más a menudo.
- Solo cambia la nota: el tipo, la fecha, el importe, el vínculo y el otro lado del traspaso se
  quedan como están. No hay permisos ni hosts nuevos.

## [1.13.3] - 2026-12-15

### Fixed

- Un ingreso ya no se empareja como traspaso con una retirada que salió después. Si los dos
  movimientos llevan la hora del banco y el ingreso va más de un minuto antes, es la otra mitad de
  un traspaso anterior. Pasaba con dos traspasos iguales en días seguidos: la entrada del primero
  llegaba el mismo día que salía el segundo y se quedaba con él.
- Si a uno de los dos le falta la hora, todo sigue como antes. No hay permisos ni hosts nuevos.

## [1.13.2] - 2026-12-12

### Fixed

- Al renovar un banco se perdía la línea «Historial que dio el banco». Ahora se conserva. Las que ya
  se perdieron no vuelven solas.

### Changed

- El aviso del final dice cuántas notas se han actualizado con el nombre. Antes, si no había
  movimientos nuevos, decía solo «Todo al día».
- No hay permisos ni hosts nuevos.

## [1.13.1] - 2026-12-12

### Fixed

- Si un movimiento que espera el nombre del comercio, ordenante o beneficiario se convierte en un
  traspaso, también recibe el nombre cuando el banco lo manda. Desde la 1.13.0 se quedaba con el
  concepto del banco. Pasaba, por ejemplo, al vincular una recarga de la tarjeta prepago.
- Solo cambia la nota de ese movimiento: el tipo, la fecha, el importe, el vínculo y el otro lado
  del traspaso se quedan como están. Si has editado la nota, se respeta, como en los demás.
- Los movimientos que ya entran como traspaso (como los redondeos) siguen sin esperar el nombre. No
  hay permisos ni hosts nuevos.

## [1.13.0] - 2026-12-01

### Fixed

- Los movimientos que esperan el nombre del comercio, ordenante o beneficiario ya no pierden lo que
  cambies en Wealthfolio en esos 14 días. Antes de escribir el nombre, el add-on lee el movimiento:
  - si has editado la nota, la deja como está y el informe lo dice;
  - si has cambiado el tipo o la fecha, los respeta, y pone el nombre en la nota si sigue siendo la
    del banco;
  - si lo has convertido en un traspaso, no lo toca.
- Si no puede leerlo, no escribe nada y lo vuelve a intentar.

### Changed

- Permiso nuevo: `activities.search`, para esa lectura. Permite leer los movimientos de todas las
  cuentas; el add-on solo lo usa cuando hay un nombre que escribir, en la cuenta de ese movimiento y
  desde los más recientes hasta llegar a él. No hay hosts nuevos.
- La lista de movimientos en espera ya no guarda el tipo ni la hora: salen de esa lectura.

## [1.12.1] - 2026-11-28

### Fixed

- Un traspaso entre dos cuentas tuyas procesado de madrugada podía no enlazarse al importarlo.
  Wealthfolio empareja los dos lados por el día que lleva escrito la fecha, y el add-on la escribía
  en UTC: si un lado caía antes de la medianoche UTC y el otro después, llevaban días distintos.
  Ahora la fecha va con el desfase de España (`2026-11-26T00:40:00+01:00`), y los dos lados llevan
  el mismo día. Pasaba desde la 1.12.0.
- Es el mismo instante que antes: Wealthfolio lo guarda igual, en UTC. Los movimientos ya
  importados no cambian. No hay permisos ni hosts nuevos.

## [1.12.0] - 2026-11-28

### Fixed

- Los movimientos cuya hora cae entre las 0:00 y las 2:00 en España entraban sin hora, porque en
  UTC todavía eran del día anterior. Ahora cuenta solo el día de España: si coincide con el
  contable, el movimiento lleva su hora. Suelen ser procesos nocturnos del
  banco.

### Added

- El momento que da el banco se guarda siempre en los metadatos del movimiento, como
  `referenceMoment` en UTC. También cuando es de otro día, como una compra del sábado que el banco
  contabiliza el lunes: el movimiento sigue en el día contable y sin hora, pero el dato queda
  guardado. Wealthfolio no lo enseña.
- No hay permisos ni hosts nuevos.

## [1.11.0] - 2026-11-28

### Added

- Los movimientos de Banco de Sabadell también entran con hora. Su referencia empieza por la
  fecha y la hora en hora española (`20261117091520…` = 17/11 a las 9:15:20). En los traspasos
  entre BBVA y Sabadell, las dos horas coinciden al segundo, o como mucho con uno de diferencia, y
  la entrada nunca va antes que la salida.
- La hora ya no está atada a BBVA: el add-on tiene una lista de formatos por banco. Un banco que
  no está en la lista entra sin hora, como antes. Añadirlo es una regla más, cuando se sepa dónde
  pone la hora y en qué zona horaria.
- Se mantiene la regla de la 1.10.0: solo hay hora si cae en el día contable. Si no, el
  movimiento entra sin hora. Los movimientos ya importados no cambian.
- No hay permisos ni hosts nuevos.

## [1.10.0] - 2026-11-28

### Added

- Los movimientos de BBVA entran con la hora que trae su referencia: en los pagos con tarjeta, la
  de la compra; en recibos y traspasos, la del proceso del banco. Wealthfolio la muestra en tu zona
  horaria bajo la fecha y ordena por ella los movimientos de cada día, también en la columna
  *Saldo*. Hasta ahora todos salían a la 1:00 (2:00 en verano), la medianoche UTC.
- El día no cambia: sigue siendo el de contabilización, como en el extracto. Si la hora es de otro
  día, como una compra del sábado que el banco contabiliza el lunes, el movimiento entra sin hora,
  igual que antes.
- Al poner el nombre del comercio en la nota de un movimiento con hora, la hora se mantiene.
- Es un formato de BBVA sin documentar. Con otros bancos, o si una referencia no trae una fecha y
  hora válidas, los movimientos entran como antes. Los movimientos ya importados no cambian.
- No hay permisos ni hosts nuevos.

## [1.9.0] - 2026-11-27

### Added

- Bajo el título de *Sincronización* se ve cuántas veces ha leído hoy el add-on los movimientos
  del banco: «Consultas de hoy: 3 de 4». PSD2 limita a unas 4 al día las consultas sin el usuario
  delante. Al llegar a 4, la línea se pone en naranja y avisa de que el banco no dejará leer más
  movimientos hasta medianoche. *Sincronizar ahora* sigue disponible.
- Es un solo número para todas las cuentas, porque cada sincronización las lee todas: el de la
  cuenta que más lleve. Solo cuenta las lecturas que el banco acepta y vuelve a cero cada día y al
  renovar un banco. Las lecturas de saldo no cuentan: el banco las lleva aparte.
- Empieza a contar al instalar esta versión: lo leído antes ese mismo día no aparece.
- No hay permisos ni hosts nuevos.

## [1.8.3] - 2026-11-27

### Changed

- La línea «Historial que dio el banco» de cada cuenta solo dice desde qué fecha dio movimientos
  el banco. Se quitan la fecha pedida, que ya está en *Bancos conectados*, y el momento en que se
  pidió. Si el banco no devolvió nada, sigue diciendo desde qué fecha se pidió.

## [1.8.2] - 2026-11-26

### Fixed

- El saldo del banco se lee en la primera sincronización del día. Si otra sincronización ese día
  importaba movimientos, Wealthfolio los sumaba y la comparación mostraba un descuadre por ese
  importe hasta el día siguiente, sin explicar por qué. Ahora el add-on recuerda que el saldo del
  banco es anterior a esos movimientos, y bajo el descuadre de esa cuenta dice «El saldo del banco
  es anterior a los últimos movimientos importados» en lugar de las causas generales. Sigue
  contando como cuenta por revisar.
- Mientras haya algún saldo así, junto a *Sincronizar ahora* aparece **Actualizar saldos**, que
  vuelve a leer el saldo solo de esas cuentas (una consulta por cuenta). Si no se pulsa, el saldo
  se lee en la primera sincronización del día siguiente.
- No hay permisos ni hosts nuevos.

## [1.8.1] - 2026-11-26

### Changed

- Los movimientos que el banco contabiliza sin el nombre del comercio, ordenante o beneficiario se
  siguen importando enseguida con el concepto del banco, y ahora el add-on espera 14 días a que
  llegue el nombre: si una sincronización de ese plazo lo recibe, reescribe la nota con lo que
  mande entonces el banco, con el nombre delante como el resto. Por ejemplo, BBVA manda «PAGO CON
  TARJETA EN SUPERMERCADOS» y añade el comercio días después, y una nómina leída el mismo día llega
  sin el ordenante y con el concepto cortado. Los traspasos entre tus cuentas (como los redondeos)
  no esperan: nunca traen nombre.
- Mientras alguno espera, cada sincronización vuelve a leer desde su fecha. Para ello el add-on
  guarda una lista corta de esos movimientos (fecha, tipo, moneda e importe) durante esos 14 días.
  Solo cambia la nota de los movimientos que importó él: si en esos días editas la nota de uno, el
  add-on la sobrescribe.
- El informe dice cuántos movimientos esperan el nombre, cuántas notas se han actualizado y cuáles
  se quedan sin él al acabar el plazo. Si Wealthfolio rechaza el cambio de una nota, se reintenta
  y, pasados 30 días, se deja de intentar con un aviso.
- Nuevo permiso `activities.update`, solo para reescribir esa nota. No hay hosts nuevos.
- Se pasa de la 1.5.2 a la 1.8.1 porque las versiones intermedias fueron pruebas personales que no
  se publicaron.

## [1.5.2] - 2026-11-26

### Changed

- Todo lo que pasa con cada cuenta se ve en un solo sitio, la tarjeta *Sincronización*: una fila
  por cuenta sincronizada con los números de la última sincronización, sus avisos, la última
  sincronización correcta y desde cuándo se vuelve a revisar, el historial que dio el banco y la
  comprobación de saldo. Las cuentas recién asociadas aparecen aunque aún no se hayan
  sincronizado, con lo que les falta.
- *Bancos conectados* queda solo para configurar (consentimiento, renovar o desconectar, cuenta de
  destino y fecha de inicio) y cada cuenta se identifica por su IBAN abreviado en lugar del
  nombre del titular.
- Las tarjetas se pliegan desde su título y el add-on recuerda cómo las dejaste. Plegadas
  muestran una línea de resumen y «Sincronizar ahora» sigue a mano. Una tarjeta plegada se
  despliega sola cuando necesita atención (un error o un descuadre en la sincronización, un
  consentimiento caducado o que caduca en 7 días, una fecha de inicio por elegir, una
  autorización a medias) y *Sincronización* se despliega siempre al sincronizar.
- El informe guarda a qué cuenta pertenece cada fila. Los de la 1.5.0 y la 1.5.1 se asocian por el
  IBAN abreviado; los anteriores se muestran aparte hasta la siguiente sincronización.

## [1.5.1] - 2026-11-23

### Changed

- La página ocupa todo el ancho de la ventana, como las de Wealthfolio, en lugar de quedarse en
  unos 900 píxeles centrados. La tabla del informe cabe entera y los mensajes de cada cuenta usan
  el ancho de su columna.
- Los errores de Enable Banking muestran su mensaje una sola vez: la API lo repite dentro del
  detalle y antes salía dos veces.

## [1.5.0] - 2026-11-21

### Changed

- El informe de sincronización identifica cada fila por su cuenta de Wealthfolio, con el banco y
  el IBAN abreviado debajo (por ejemplo «Cuenta corriente» / «BBVA · ES91 •••• 1332»), en
  lugar del nombre que da el banco, que suele ser el del titular y se repite en todas. Los
  mensajes de progreso y la lista de movimientos rechazados usan también la cuenta de Wealthfolio.
  El informe guardado antes se sigue viendo como antes hasta la siguiente sincronización.

## [1.4.0] - 2026-11-21

### Added

- Interfaz en inglés además de en español: sigue el idioma de Wealthfolio, y cualquier idioma sin
  traducción se muestra en inglés. Los mensajes de la sincronización también se traducen, incluido
  el último informe guardado.
- Fechas e importes con el formato regional que tengas en Wealthfolio, en lugar de fijo en español.
- README en inglés (`README.md`) y en español (`README.es.md`), licencia MIT (`LICENSE`) y avisos
  de marcas y de seguridad.

### Changed

- Nuevo nombre: «Enable Banking Sync for Wealthfolio», para que no parezca un add-on oficial de
  Wealthfolio ni de Enable Banking. El identificador no cambia: se actualiza sin perder datos.
- La descripción, la entrada de la barra lateral («Bank sync») y la explicación de los permisos
  del manifest están en inglés: Wealthfolio solo admite un idioma para ellos.
- El aviso de que el banco no compartió ninguna cuenta explica que hay que vincular en Enable
  Banking cada cuenta que se quiera usar.

## [1.3.0] - 2026-11-20

### Changed

- La primera sincronización de cada cuenta, y cualquiera que empiece hace más de 90 días, pide a
  Enable Banking el historial más largo que conserve el banco desde la fecha de inicio
  (`strategy=longest`). El informe y «Bancos conectados» dicen desde qué fecha dio movimientos.

### Fixed

- Si se pedía más historial del que guarda el banco, BBVA devolvía una lista vacía y la cuenta
  se daba por sincronizada: las siguientes sincronizaciones empezaban una semana atrás y el
  historial intermedio se perdía sin aviso. Ahora entra lo que el banco tenga y, si no devuelve
  nada, la cuenta no se da por sincronizada.

## [1.2.4] - 2026-11-20

### Changed

- Cuando Wealthfolio no deja salir una petición (lo habitual: instalar o actualizar el add-on
  sin marcar `api.enablebanking.com` en «Hosts de red»), el add-on lo dice y explica cómo
  aprobarlo, en lugar de mostrar «No se pudo completar la operación». En la sincronización se
  avisa una vez y no se insiste con el resto de cuentas.
- README: la casilla de «Hosts de red» hay que marcarla al instalar y al actualizar.

## [1.2.3] - 2026-11-20

### Fixed

- Ningún movimiento llegaba a Wealthfolio: la sincronización fallaba con «No se pudo completar
  la operación». Wealthfolio exige el campo `symbol` en cada fila (vacío para movimientos de
  efectivo), aunque el tipo del SDK lo marca como opcional, y el add-on no lo enviaba.
- Si Wealthfolio rechaza la validación entera, el error aparece en el informe con su código y
  se conservan los saldos leídos, en lugar de abortar la sincronización con un mensaje genérico.

## [1.2.2] - 2026-11-20

### Fixed

- No se podía escribir el año en «Importar desde»: el campo se guardaba y se redibujaba con cada
  tecla y el año quedaba como 0026. Ahora solo se guardan fechas completas y válidas (desde el
  01/01/2000 y no futuras) y se avisa si no lo son. Una fecha imposible guardada antes bloquea
  esa cuenta con un aviso en lugar de sincronizar.
- La columna de la fecha se ensanchaba con el texto de ayuda: usaba una clase de estilo
  (`sm:w-48`) que Wealthfolio no incluye. Revisadas todas las clases del add-on.

## [1.2.1] - 2026-11-20

### Changed

- Textos: el add-on se describe como sincronización PSD2 mediante Enable Banking.

## [1.2.0] - 2026-11-20

### Changed

- Quitado el permiso `activities.search`: el add-on ya no lee los movimientos que tienes en
  Wealthfolio (era el permiso de lectura más amplio y solo servía para la primera
  sincronización). Ahora eliges tú la fecha de inicio de cada cuenta: no hay fecha por defecto
  y, hasta que la elijas, esa cuenta no se sincroniza. Quedan 10 funciones declaradas.

### Fixed

- Al renovar el consentimiento del banco se perdían los movimientos retenidos (pendientes o
  rechazados), la fecha de inicio elegida y el último saldo leído.

## [1.1.0] - 2026-11-20

### Fixed

- Los movimientos que Wealthfolio rechazaba se perdían si eran de más de 7 días antes: ahora la
  siguiente sincronización vuelve a leer desde su fecha hasta que entran.
- Lo mismo con los pendientes que el banco contabiliza más de 7 días después.
- Las filas que la importación descartaba como no válidas se contaban como importadas.
- La primera sincronización de una cuenta que ya tenía movimientos de un CSV podía duplicarlos
  (Wealthfolio solo los reconoce si coincide también el comentario). Ahora se propone empezar el
  día siguiente al último y, si la fecha se solapa, la cuenta se bloquea con un aviso.
- Requiere Wealthfolio 3.13.1: en Windows, la 3.13.0 admite unos 1.280 caracteres por secreto
  y no puede guardar la clave privada RSA (ocupa unos 1.700 o más).

### Added

- Traspasos entre tus cuentas sin IBAN (pago de tarjeta, recargas, «traspaso»), desactivable.
- Saldo del banco (como mucho una lectura al día) comparado con el de Wealthfolio.
- Script de empaquetado multiplataforma (`scripts/package.mjs`).

## [1.0.0] - 2026-11-20

### Added

- Configuración de la aplicación de Enable Banking (ID + clave privada `.pem`, guardada como secreto).
- Conexión de bancos vía PSD2 (`/auth` → `/sessions`) con renovación del consentimiento que conserva las asociaciones.
- Asociación de cada cuenta bancaria con una cuenta de Wealthfolio y fecha inicial de importación.
- Botón «Sincronizar ahora»: descarga los movimientos contabilizados, los valida con `checkImport` e importa solo los nuevos (`sourceRecordId`).
- Detección de transferencias entre cuentas propias e intereses.
