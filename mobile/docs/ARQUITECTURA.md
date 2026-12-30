# Arquitectura de Adar Mobile

[Inicio](../README.md) · [Decisiones y permisos](DECISIONES.md) · [Pruebas de desarrollo](DESARROLLO.md) · [PRD](PRD.md)

Un cliente compartido para iOS, iPadOS y Android se conecta por Tailscale al proceso principal de Adar Desktop. El Mac ejecuta Git, mantiene las terminales y usa las cuentas del usuario. El móvil conserva su propia navegación.

```text
Adar Mobile · React Native + Expo + TypeScript
    │
    │   Red privada de Tailscale
    ├── HTTPS   Consultas, operaciones y comprobación de resultados
    ├── WSS     Eventos, progreso y terminales en directo
    │
    ▼
Adar Desktop · Proceso principal de Electron
    │
    ├── API móvil · vínculo, permisos, sesiones y eventos
    └── Backend del Mac · Git, archivos, terminales y proveedores de PR
```

## Cliente móvil

| Elección | Responsabilidad |
| --- | --- |
| React Native, Expo y TypeScript | Una base de código para teléfono, plegable y tableta. Usar [Development Builds compiladas localmente](https://docs.expo.dev/guides/local-app-development/) y añadir [módulos en Swift o Kotlin](https://docs.expo.dev/workflow/customizing/) cuando haga falta. |
| Expo Router | Rutas de equipo, proyecto y detalle. Al cambiar la distribución, conservar la tarea y su camino de vuelta. |
| Zustand | Estado local de la interfaz, paneles, foco, selección y borradores en memoria. |
| TanStack Query | Consultas al Mac, paginación y actualización al recibir eventos. Separar los datos por equipo y alcance. Retirar los datos cuyo permiso se haya perdido. |
| React Native Skia | Dibujar nodos, carriles y merges del grafo a partir del algoritmo compartido. Virtualizar las filas visibles. |
| Reanimated y Lucide | Transiciones, gestos e iconos coherentes con [Basoa](../../src/renderer/src/styles/theme.css) y los [componentes de la v4](../design/componentes.html). |
| Expo SecureStore | Guardar la credencial de vinculación de este dispositivo con cada Mac. Las credenciales de Git y de los proveedores permanecen en el Mac. |

### Terminal y editor

El cliente usa **xterm.js** para la terminal y **CodeMirror 6** para el editor, cada uno en una WebView local y aislada. El cliente controla la conexión, el teclado auxiliar, el foco y los permisos. La terminal real permanece en el Mac bajo `node-pty`. El editor trabaja sobre una versión del archivo y el Mac comprueba esa versión al guardar.

La compilación incluye código, estilos y fuentes de ambas vistas. Las páginas locales tienen la red bloqueada. El cliente nativo interpreta mensajes concretos del editor y de la terminal. La salida de procesos y el contenido de archivos se tratan como datos sin privilegios.

El Mac identifica una terminal por su ID y su instante de inicio. Cada proceso de agente añade otro identificador, `agentRun`. Si cambia el agente de una terminal, el proceso nuevo no recibe sus borradores, solicitudes ni adjuntos. Las notas privadas siguen asociadas al proyecto y a la rama mientras se conserve el permiso de lectura.

El teclado y la barra de atajos comparten una secuencia local en la [vista de terminal](../views/terminal.ts). [El cliente](../src/features/terminalKeys.ts) abre una secuencia nueva cada vez que el Mac le concede el teclado. Si se pierde una edición, se duplica un mensaje o llega una tecla durante la revisión de un pegado, la app deja de escribir y pide comprobar la línea. El Mac verifica por separado el turno de control y la secuencia de entrada en WSS. La vista local solo conoce un número de turno propio. Al tocar la terminal o una tecla, `Terminals.acquire` pide el turno y espera como máximo cuatro segundos. Si no llega, la tecla se descarta.

En la terminal de un agente, el cliente cambia el Intro del teclado por la secuencia que Desktop usa con Mayús+Intro (`ESC CR`), que añade una línea. «Send» manda el retorno. Con un menú abierto el botón se llama «Enter» y manda lo mismo (`inMenu`). Claude Code dice a la terminal cuándo espera, sigue o se detiene (`OSC 7501`), también al rechazar un permiso, y el Mac no toma ninguna tecla como respuesta mientras espera. Con otros agentes, o con un Adar anterior, cualquier tecla cuenta como respuesta. Para esos casos el cliente recuerda si lo último que escribió cierra el menú: retorno, Esc o una cifra (`closesMenu`). En ese menú Claude Code no hace nada con `ESC CR`. Lo que se escribe en la terminal retira la solicitud, sin aviso para quien lo escribió. Si el teclado aún compone una palabra, la vista la confirma antes de enviar. El Mac coloca en el mensaje una imagen con la misma ruta que escribe al soltar un archivo en la terminal.

Un programa a pantalla completa guarda lo que ya no se ve, y la terminal no tiene historial que recorrer. Cuando el dedo pasa del borde, la vista envía `wheel` con las filas, la celda y lo que escucha el programa. El cliente decide las teclas (`wheelKeys`): la rueda en formato SGR si el programa escucha el ratón o, en uno como `less`, las flechas. En un agente nunca manda flechas, porque elegirían otra respuesta. Las filas salen juntas cada 50 ms como mínimo, porque Claude Code acelera si oye la rueda más deprisa. Para el Mac, la rueda no es una respuesta (`typedOf`) y no retira una solicitud. Pide el turno como cualquier tecla. Si el Mac lo recupera durante la inercia, solo otro gesto vuelve a pedirlo.

El Mac conserva entre 300.000 y 400.000 caracteres de salida. Tras una sesión larga puede faltar el primer dibujo de uno de estos programas. En ese caso `TerminalManager.redraw` le quita una fila durante 120 ms para que lo dibuje todo otra vez, y `mouse` indica al cliente qué modos de ratón activó.

En Android, Atrás puede ocultar el teclado sin quitar el foco del campo. Al tocar la terminal, AdarWindow pide al sistema [mostrar el teclado](https://developer.android.com/develop/ui/views/touch-and-input/keyboard-input/visibility) para la vista que ya tiene el foco y el control. La petición no pide el turno al Mac.

### Preguntas y permisos de Claude Code

En **Settings → Mobile → Answer live requests** el usuario puede permitir que un móvil responda a las solicitudes de las nuevas sesiones del lanzador Claude Code. Es independiente del envío de texto a la terminal. Adar añade un [hook de PermissionRequest](https://code.claude.com/docs/en/hooks#permissionrequest) a la configuración temporal del lanzador. Respeta las sesiones que ya usan un archivo de ajustes propio.

El [gestor de solicitudes del Mac](../../src/main/mobile/claude.ts) identifica una sesión mediante una cabecera privada en un socket Unix. Comprueba el proceso de agente, su directorio y los permisos del dispositivo conectado. El móvil necesita salida de terminal, control y dirección de agentes. Las herramientas de archivos exigen además lectura y, si escriben, edición. Los argumentos pueden contener información sensible.

- La [tarjeta de solicitud](../src/features/agentRequest.tsx) queda fija sobre la barra de la terminal. Admite una pregunta de selección única o texto libre, y permite aceptar una vez o rechazar una petición de Bash, Read, Edit o Write. Un toque decide solo si la tarjeta muestra la petición entera, con todos sus argumentos. Si no cabe o contiene caracteres poco comunes, la tarjeta dice qué más incluye y «View in full» la abre en una hoja, con «Allow once» debajo del texto. Los toques se ignoran durante los primeros 600 ms tras aparecer o cambiar.
- Los hooks se añaden al lanzar Claude Code si algún dispositivo vinculado puede responder, aunque el servicio esté caído en ese momento. Mientras nadie escucha, el hook termina enseguida y la petición sigue en el Mac. Con el acceso apagado no se añaden.
- La respuesta vuelve por el canal que abrió la herramienta. Se descarta una decisión tardía o duplicada. La entrada local, el cambio de proceso o de permisos, una segunda solicitud simultánea y el límite de 45 segundos pueden invalidar la primera.
- Las demás solicitudes se resuelven desde la terminal o en el Mac. Un mensaje impreso por un agente puede avisar de que necesita ayuda. Solo la solicitud vigente admite una decisión directa. El recibo de Adar confirma que se envió esa decisión. El resultado de la herramienta se comprueba en la sesión.

### Enlaces externos y ventanas

La [vista web de T04](../modules/adar-page/) abre sitios HTTPS sin compartir los canales de terminal y editor. En iOS utiliza un almacén web no persistente. En Android asigna un perfil de WebView distinto por sesión e intenta borrar sus datos al cerrar. Si el motor instalado carece de múltiples perfiles, el cliente ofrece abrir el enlace en el navegador del dispositivo. También pide confirmación para salir del origen inicial. El cliente nunca abre un puerto en el Mac para mostrar una URL local.

El [módulo de ventana](../modules/adar-window/) informa de las áreas que el sistema reserva y recoge atajos de teclado. Android usa la información de la bisagra de Jetpack WindowManager. En iOS 27.1 y posteriores se consultan las áreas de división y las guías de la barra lateral cuando están presentes. La navegación de esa franja ocupa la altura libre que da la guía y se centra en el eje que comparten el reloj y los controles del sistema, que no coincide con el centro de la franja. Los [paneles](../src/components/panels.tsx) se distribuyen según el espacio útil y el tamaño de letra. Cambiar de distribución mantiene la misma selección y la sesión de trabajo.

## Acceso desde el Mac

El servicio móvil se activa en Settings → Mobile y vive en el proceso principal de Electron. Debe funcionar con la ventana cerrada, minimizada o la pantalla bloqueada mientras el Mac esté despierto. Al desactivarlo o salir con ⌘Q, cerrar el servicio y las conexiones. Sin daemon independiente, cuentas de Adar ni infraestructura propia en la nube.

**Acceso directo por la IPv4 de Tailscale.** El Mac valida el estado, la identidad del nodo y que la dirección esté asignada a un túnel activo. Solo escucha en esa IP, en TCP 43871. Identifica el nodo de origen y comprueba el vínculo de ese dispositivo antes de servir datos. Sin túnel, el servicio deja de aceptar peticiones. No se configura Serve, Funnel, MagicDNS, el cortafuegos ni ningún permiso de la red. [Direcciones de Tailscale](https://tailscale.com/docs/concepts/ip-and-dns-addresses) · [CLI de Tailscale para macOS](https://tailscale.com/docs/reference/tailscale-cli?tab=macos).

El Mac genera un certificado local con la IP en el campo SAN, válido durante 800 días. Protege la clave privada con `safeStorage`. Al cambiar la identidad o la IP hay que verificar el Mac y generar otro vínculo. Durante los últimos 30 días de validez, los ajustes ofrecen renovar y revocar los vínculos anteriores. [Requisitos de certificados de Apple](https://support.apple.com/en-us/103769).

[AdarTransport](../modules/adar-transport/) usa Network.framework en iOS y OkHttp en Android, con TLS 1.2 como mínimo. La confianza se limita a ese Mac. Se comprueban la huella SHA-256 del certificado en DER, su vigencia y la IP. Se excluyen redirecciones, confianza global y envío de credenciales por URL. En iOS, cada POST usa una conexión y acepta una sola respuesta JSON con longitud explícita y limitada. [Identidad de red local en Apple](https://developer.apple.com/documentation/network/creating-an-identity-for-local-network-tls).

### Identidad y permisos

El [lector de vinculación](../src/features/pairingScanner.tsx) pide permiso de cámara al elegir escanear y espera a que la app vuelva a primer plano. La [pantalla M02](../design/movil/M02-escanear.html) mantiene la cámara dentro del marco verde, con el cierre arriba y «Type the code by hand» abajo. En iOS e iPadOS, [AdarScanner](../modules/adar-scanner/ios/AdarScannerModule.swift) integra la [vista previa de AVFoundation](https://developer.apple.com/documentation/avfoundation/avcapturevideopreviewlayer/ispreviewing). Android usa [Expo Camera](https://docs.expo.dev/versions/latest/sdk/camera/). El lector solo entrega el texto del QR. Sale de la cámara al leer el código, cambiar de método o dejar la app. Si la cámara no se inicia permite reintentar o escribir los datos. El permiso denegado tiene una salida propia a Ajustes.

1. Mostrar durante dos minutos un QR de un solo uso con versión, dirección, huella completa y clave aleatoria. En el enlace manual se introducen IP, 24 caracteres hexadecimales de la huella y un código de ocho cifras. Solo `ping` permite una huella abreviada y un cuerpo vacío. La aplicación comprueba la huella completa antes de enviar el código. Ambos equipos muestran seis cifras derivadas de la oferta, dirección, huella e identidad del dispositivo. Confirmar la coincidencia en el Mac. Seleccionar carpetas y [permisos independientes](DECISIONES.md). Solo «Status and history» se ofrece activado inicialmente.
2. El móvil genera un secreto de 256 bits y envía su resumen SHA-256 al solicitar el vínculo. El Mac vincula ese resumen al identificador estable del nodo de Tailscale. Autenticar cada dispositivo con la credencial propia y revocable en ambos canales. Comprobar en el Mac el permiso y el destino de cada petición, suscripción, evento y entrada de terminal. Filtrar también búsquedas, resultados de operaciones y contadores.
3. Al revocar, cortar el acceso en el Mac aunque el móvil pierda el aviso. En el cliente, retirar la credencial y los datos de ese equipo al conocer la revocación. Una desconexión ordinaria conserva el vínculo y permite reconectar automáticamente.

La API móvil enumera operaciones permitidas y valida sus datos en el Mac. El [puente HTTP de desarrollo](../../src/server/bridge.ts) sigue siendo local. Mantener fuera del canal remoto el despachador IPC, la API completa de escritorio y cualquier mecanismo genérico de ejecución de comandos.

## Protocolo entre móvil y Mac

| Canal | Uso |
| --- | --- |
| HTTPS · Vinculación y consultas | Vínculo, permisos, estado inicial, proyectos, agentes, historial paginado, diffs, lectura de archivos, revisiones y resultado de una operación. |
| HTTPS · Operaciones | Guardar archivos, responder a una solicitud de agente, cambiar el repositorio, hacer commit, pull, push, merge y publicar revisiones. Identificar cada operación y validar sus condiciones antes de aplicarla. |
| [WebSocket seguro (WSS)](https://reactnative.dev/docs/network) | Cambios de agentes, archivos y repositorios, progreso de Git, avisos internos, control de sesiones y cambios de permisos. |
| WSS binario | Salida en directo y entrada de teclado de la terminal autorizada. Identificar la sesión y comprobar el control exclusivo antes de aceptar entrada. |

El [contrato v1](../../packages/mobile-protocol/index.ts) define los mensajes y la validación Zod en ambos extremos. Las rutas POST están bajo `/v1/`. `ping` y `claim` son las únicas peticiones sin credencial. `link` comprueba la aprobación o retira la solicitud del propio móvil al cancelar. Durante los cinco minutos siguientes cada dispositivo puede retirar su propio vínculo aunque se haya vinculado otro o se reinicie el Mac. Solo se confirma la retirada al recibir `withdrawn: true`. Si el Mac no la confirma, el móvil pide comprobar el vínculo en **Settings → Mobile**. El Mac solo guarda un dispositivo tras recibir la confirmación de su clave. `snapshot` recupera la sesión y `read` admite consultas tipadas. `act` registra la operación. `result`, `checked` y `cancel` permiten comprobar su estado, confirmar una resolución manual y cancelar las operaciones compatibles. `/v1/events` exige autorización antes de abrir el WebSocket.

Cuando el Mac reconoce una carpeta de la versión 0.43 tras verificar su identidad, guarda la correspondencia de identificadores junto con los permisos de cada dispositivo. La comunica en `snapshot`, `ready` y los cambios de permisos. El móvil conserva el trabajo autorizado y consulta los recibos pendientes con el identificador vigente. El anterior solo sirve para reconocer recibos ya guardados. Retirar el proyecto elimina la correspondencia.

Los mensajes de control viajan en JSON. Cada [trama de terminal](../../packages/mobile-protocol/frames.ts) lleva 16 bytes de cabecera en orden de red con el canal, el identificador de control y la secuencia, seguidos de texto UTF-8. El Mac conserva hasta 400.000 unidades UTF-16 de salida por proceso. Las recorta a 300.000 cuando supera ese límite. La entrada empieza en la secuencia 1 al conceder el Mac el teclado y tras un salto de salida declarado. Si la salida va más rápido que la red, espera en ese historial. Cuando ya no cabe, el Mac declara el salto y la vista vuelve a cargar el tramo reciente sin perder el control del teclado. Al terminar el proceso se encola la salida pendiente antes de `end`. Si ya no cabe o se perdió historial, `end.gap` avisa al móvil. El móvil envía latidos y ambos extremos invalidan la sesión tras 15 segundos sin respuesta.

Los clientes nativos validan el destino y la huella antes de enviar. Cada respuesta HTTP debe incluir un único tamaño, expresado en bytes, y JSON en UTF-8. El máximo es de 16 MiB por respuesta y 6 MiB por envío. Una respuesta truncada exige recuperar el estado de la operación. Un envío del móvil debe cumplir el contrato exacto. En lo que llega del Mac, el móvil ignora los campos y los tipos de evento que no conoce, así un Mac más nuevo sigue funcionando. Otra versión del protocolo o un evento conocido mal formado detienen la sesión. Los envíos grandes tienen un plazo según su tamaño. El resto, 20 segundos. Los enlaces del sistema abren el flujo de inicio normal o conservan la pantalla en curso. El cambio de Mac y la vinculación se inician desde Adar.

### Sincronización de Git

El móvil siempre identifica el commit revisado por su SHA al fusionar. Solo incluye el nombre de la referencia cuando el Mac anuncia `mergeRef` en la respuesta de `workspace`. Es compatible con Desktop 0.43.1 y evita reenviar una operación para descubrir qué admite el Mac.

El Mac distingue los nombres de los remotos de los nombres de las ramas. Si el seguimiento admite varias interpretaciones, comprueba el remoto y la referencia configurados en Git antes de ofrecer una publicación. Los remotos que solo se distinguen por mayúsculas pueden compartir referencias en un volumen del Mac. La app impide crear ese conflicto y detiene las operaciones afectadas si ya existe.

La hora del último fetch correcto se conserva durante la sesión de Desktop. Se asocia al repositorio, al nombre y a la URL de lectura. El fetch de todos se registra por separado para la lista de remotos existente en ese momento. Un cambio de hora sin cambios en las referencias no invalida el pull. Un cambio en las referencias durante el fetch sí obliga a revisar el resultado antes de integrarlo.

El móvil muestra el remoto y la rama por separado al confirmar un push. Si Git tiene otra URL para escribir, la comparación describe la URL de lectura. Se permite un push normal y se remiten al Mac los borrados remotos y el push forzado. Cuando coinciden ambas direcciones, el push forzado exige un lease con el SHA revisado. Si la publicación se confirma pero la configuración de seguimiento queda pendiente, la app informa de ambos resultados.

### Recuperación tras un corte

**Operaciones.** Asignar un identificador único antes del envío para poder consultar el resultado aunque se pierda la primera respuesta. El Mac compara la huella de la operación para reconocer duplicados. Guarda recibos identificados por dispositivo y operación y limpia los de más de siete días al arrancar. El móvil persiste solo la información mínima de las operaciones sin resolver. Distinguir el commit de su push y los comentarios ya publicados de los pendientes.

| Resultado comprobado | Acción del móvil |
| --- | --- |
| En curso | Recuperar el progreso de esa operación. |
| Completada | Mostrar el resultado y actualizar las vistas afectadas. |
| Fallo confirmado antes del envío o publicación ausente verificada | Ofrecer un reintento explícito de la parte pendiente. |
| Resultado desconocido | Mantener «Unconfirmed». Consultar al Mac y, si procede, al proveedor. La falta de respuesta o de registro no demuestra que la operación fallara. |

**Sesiones.** Al reconectar, verificar equipo, compatibilidad, permisos y sesión antes de recuperar datos. Actualizar las consultas y suscripciones vigentes. Usar números de secuencia por sesión para recuperar la salida disponible sin duplicarla. Si falta historial, indicarlo. Si cambió el proceso, distinguir una terminal nueva de una conversación reanudada.

**Entrada.** El Mac tiene prioridad. Soltar el turno al perder foco, conexión o permiso y volver a pedirlo solo con un gesto del usuario. Nunca reproducir teclas, órdenes, aprobaciones ni escrituras pendientes al reconectar. Una actualización de la interfaz tampoco debe repetir una operación.

## Organización del repositorio

Desktop y Mobile comparten repositorio. Mantén la lógica pura común junto a sus pruebas.

| Ruta | Contenido |
| --- | --- |
| `mobile/app/` | Rutas de Expo Router. |
| `mobile/src/` | `components/`, `features/`, `connection/`, `stores/` y `theme/`. |
| `mobile/assets/` y `mobile/package.json` | Recursos del cliente y sus propias dependencias. Las maquetas permanecen en `mobile/design/`. |
| `mobile/modules/adar-transport/` | Transporte nativo y pruebas de Swift. |
| `mobile/modules/adar-scanner/` | Vista previa y lectura de QR en iOS e iPadOS. |
| `mobile/modules/adar-window/` | Ventana, pliegue, zonas reservadas y teclado físico. |
| `mobile/modules/adar-page/` | Navegación HTTPS externa y política de aislamiento por plataforma. |
| `mobile/views/` | Terminal, editor y canal local, empaquetados con `npm run views`. |
| `src/main/mobile/` | Ciclo de vida, TLS, Tailscale, dispositivos, catálogo de carpetas, lecturas, operaciones, recibos, agentes, terminales y pestañas en Electron. |
| `packages/mobile-protocol/` | Contratos de la API móvil, eventos, versiones, errores y validaciones compartidas. |
| `packages/git-graph/` | [Algoritmo de carriles](../../packages/git-graph/index.ts) común. Cada cliente dibuja el grafo con su propio renderizador. |
| `packages/core/` | Tipos y funciones puras reutilizables para [Git](../../src/shared/types.ts), [preparación parcial](../../src/shared/patch.ts), [agentes y terminales](../../src/shared/terminal.ts) y [revisiones](../../src/shared/review.ts). |

Compartir lógica de presentación y cálculo mantiene consistentes ambos clientes. El Mac conserva la autoridad para validar y ejecutar cada acción, incluso si el móvil ya calculó una vista previa.
