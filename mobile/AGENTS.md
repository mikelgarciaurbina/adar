# Adar Mobile

Aplica las [instrucciones del repositorio](../AGENTS.md) y esta guía al trabajar en `mobile/`. Desktop y Mobile comparten repositorio. La integración con el Mac también afecta a `src/main/`, `src/shared/` y los paquetes compartidos.

## Antes de cambiar algo

1. Lee las [decisiones vigentes](docs/DECISIONES.md) y la [arquitectura](docs/ARQUITECTURA.md). El acceso es directo a la IP privada de Tailscale, con certificado local verificado en ambos canales.
2. Localiza el identificador de la tarea en el [PRD](docs/PRD.md) y la [tabla de cobertura](design/especificacion.html#cobertura). Revisa la pantalla, sus variantes y el [recorrido](design/recorridos.html) correspondiente.
3. Sigue la [guía de desarrollo](docs/DESARROLLO.md). Ejecuta `npm run typecheck` y `npm test` desde `mobile/`. Tras cambios nativos vuelve a compilar el cliente. Comprueba tanto lectura como escritura autorizada.

## Cliente y código compartido

- Usa React Native, Expo y TypeScript para iOS, iPadOS y Android. Trabaja con Development Builds locales. Añade Swift o Kotlin cuando haga falta una integración nativa.
- Coloca las rutas de Expo Router en `mobile/app/` y el resto del cliente en `mobile/src/`. Usa Zustand para estado de interfaz y TanStack Query para consultas al Mac. Separa los datos por equipo y alcance. Desactiva el reenvío automático de escrituras.
- Usa React Native Skia y filas virtualizadas para el grafo, Reanimated para transiciones y Lucide para iconos. Importa cada icono desde `src/components/icons.ts`, porque el índice de la biblioteca los empaqueta todos. Mantén xterm.js y CodeMirror 6 en WebViews locales separadas y aisladas. Empaqueta sus fuentes con `npm run views`. Evita editar la salida generada en `src/generated/`. Mantén fuera de ellas las credenciales y la conexión al Mac. Evalúa una terminal nativa si falla la prueba en dispositivos reales.
- Mantén los contratos en `packages/mobile-protocol/`, el [algoritmo del grafo](../src/renderer/src/components/graph/layout.ts) en `packages/git-graph/` y la lógica pura reutilizable en `packages/core/`. Conserva las pruebas de Desktop. Mantén las dependencias del cliente en `mobile/package.json`.
- Conserva `com.overlayon.adar` como `ios.bundleIdentifier` y `android.package` en `app.json`. No guardes en el repositorio certificados, perfiles de desarrollo ni identificadores de dispositivos o de equipos de firma.
- Los proyectos generados de Xcode y Gradle se pueden regenerar. Cambia las opciones en `app.json`, el enlace de módulos en `package.json` y la implementación nativa en `modules/`. [AdarWindow](modules/adar-window/) informa de la zona reservada y gestiona el teclado. [AdarPage](modules/adar-page/) mantiene la navegación externa separada de las vistas locales.

## Comunicación con el Mac

- Prueba el primer permiso, retorno a primer plano, denegación y reintento del lector. Mantén la [pantalla M02](design/movil/M02-escanear.html) de Adar y el acceso al código manual siempre visibles. Integra la vista previa de [AdarScanner](modules/adar-scanner/) con AVFoundation en iOS y la de Expo Camera en Android. Al salir suelta la cámara y descarta lecturas tardías. En el enlace manual conserva la IP, huella y código en campos independientes.
- Prueba el QR en la pantalla física del iPhone sin una sesión de **View Screen** de Device Hub, que bloquea la cámara. Sigue la [guía de dispositivos](docs/DESARROLLO.md#prueba-en-un-iphone-o-ipad) y evita capturar contenido personal.
- Para una prueba desechable usa `npm --prefix mobile run demo` desde la raíz del Mac. Arranca Desktop sin activar el acceso. Comprueba el arranque con `npm --prefix mobile run test:demo`. Evita compartir proyectos reales o usar credenciales personales con el perfil temporal.
- El servicio de `src/main/mobile/` vive en el proceso principal de Electron. Debe seguir disponible con la ventana cerrada y terminar con ⌘Q. Prescindimos de un daemon independiente y de cuentas o servidores de Adar. En el móvil los avisos se muestran dentro de la app.
- Usa HTTPS para vinculación, lecturas, operaciones y consultas de resultado. Usa WebSocket seguro (WSS) para eventos, progreso y terminales en directo. Valida en ambos extremos el contrato versionado de JSON tipado y el flujo binario de terminal.
- Escucha únicamente en la IPv4 privada de Tailscale del Mac, puerto 43871. Verifica nodo, interfaz e identidad del par. No actives Serve, Funnel ni acceso LAN. No solicites certificados públicos. La CLI de Tailscale solo consulta el estado y la identidad.
- El módulo [adar-transport](modules/adar-transport/) usa Swift y Kotlin. Mantén sincronizadas las listas de rutas, las restricciones de dirección y el formato de la huella en ambas plataformas. Solo `ping` puede usar una huella abreviada. Nunca envíes credenciales en una consulta de prueba ni aceptes redirecciones.
- Identifica cada operación antes de enviarla. Tras un corte, consulta su estado por el mismo identificador. Recupera la salida de terminal por sesión y número de secuencia. Si falta historial, indícalo.

## Límites del acceso remoto

- El acceso empieza desactivado y exige Tailscale en ambos dispositivos. Vincula mediante QR temporal de un solo uso o código manual, compara el código en ambos equipos y exige aprobación en el Mac. Guarda la credencial revocable y la huella completa en Expo SecureStore. El Mac conserva la clave de su certificado cifrada con `safeStorage` y solo el resumen de cada credencial de dispositivo.
- El Mac verifica el vínculo y los [ocho permisos por dispositivo y carpeta](design/especificacion.html#permisos) en cada petición, suscripción, evento y recuento. Al vincular, deja la selección vacía. Al añadir proyectos, propón solo **Status and history**. Comparte el borrador entre **All projects**, **By group** y **Custom**, y confirma la ejecución una vez por selección. Revocar un dispositivo invalida su acceso aunque no reciba el aviso.
- Mantén [el puente de desarrollo](../src/server/bridge.ts) local. Evita exponer `AdarApi`, el despachador IPC o un ejecutor de comandos genérico. El móvil necesita operaciones explícitas y datos mínimos. Conserva las restricciones actuales del escritorio al trabajar en terminales y archivos.
- Mantén credenciales de Git y proveedores en el Mac. Excluye secretos, códigos de vinculación, salida de terminal y contenido de archivos de los registros. Al perder permiso de lectura, retira el contenido afectado, incluidos borradores en memoria.
- Respeta la confianza del repositorio y las protecciones del escritorio. Valida rutas, versiones y referencias en el Mac. Usa `GitContext` y `ctx.exclusive` para mutaciones. Confirma acciones destructivas y publicaciones con su destino visible.

## Reglas de interacción

- Escribir en una terminal no tiene pasos previos. Un toque en ella o en cualquier tecla de la barra pide el teclado al Mac (`Terminals.acquire`) y escribe solo si se concede. No muestres ese turno como algo que el usuario deba tomar o devolver. Sigue siendo exclusivo y exige permiso. El Mac tiene prioridad. Suelta el turno al perder foco o conexión. La única excepción es la pregunta de iOS al pegar, 15 segundos como máximo y nunca en segundo plano. Una señal de terminal nunca autoriza una acción de agente.
- Recorrer un programa a pantalla completa le manda la rueda (`wheelKeys`). Pide el turno sin avisar y nunca manda flechas a un agente. La barra de la terminal contiene solo escribir, imágenes, ajuste al ancho y enviar. Las demás teclas van en el panel que despliega «Keys».
- Vincula cada respuesta con el proyecto, la terminal, su inicio y el proceso de agente. Comprueba `agentRun` antes de añadir texto y entregar adjuntos. El mensaje a un agente se escribe en su propia terminal, sin otra caja ni confirmación. Con un agente, el Intro del teclado añade una línea y solo «Send» envía (también ⌘ o Ctrl con Intro en un teclado físico). Mientras muestra un menú, ese retorno acepta la opción marcada: el botón se llama «Enter» y no lleva color. En una shell, Intro ejecuta. Las líneas de código, las notas y las imágenes entran en ese mismo mensaje. El recibo solo confirma que se colocaron ahí.
- Mantén separadas las marcas de lectura, archivo visto y versión revisada. Antes de aprobar, solicitar cambios o fusionar, comprueba la comparación explícita de Archivos, las referencias, el proveedor y la cuenta. Una publicación parcial conserva lo que no se pudo identificar en el proveedor.
- Al reconectar, valida de nuevo permisos, sesión y resultado. Nunca reenvíes teclas ni acciones pendientes. «Unconfirmed» exige comprobar antes de ofrecer repetir. Revisa [concurrencia](design/especificacion.html#simultaneo) y [resultados inciertos](design/especificacion.html#estados).
- Escribe en inglés todo lo que muestra la app, igual que en Desktop, y también los mensajes que envía el Mac (`src/main/mobile/`). Son textos fijos, sin sistema de traducción. Las fechas usan `LOCALE` de [dates.ts](src/components/dates.ts). Esta documentación y las maquetas de `design/` siguen en español.
- Usa [Basoa](../src/renderer/src/styles/theme.css) y los [componentes de la v4](design/componentes.html). Adapta los paneles al espacio útil. Conserva foco, selección, cursor y borradores autorizados al plegar o redimensionar. Ofrece alternativas visibles a los gestos.
- `design/` contiene solo la referencia visual vigente y sus datos de ejemplo. Mantén el código del cliente separado de las maquetas. Al renovar el diseño, conserva la entrada `design/index.html`, las rutas relativas, las fuentes y las licencias. Revisa los enlaces desde `docs/`.

## Al entregar

- Prueba el recorrido afectado, el acceso denegado y la pérdida de conexión. Para la interfaz, comprueba los tres tamaños, ambos temas, texto ampliado y accesibilidad. Indica qué se verificó con datos ficticios y qué se probó en dispositivos reales.
- Si cambias la terminal, el editor o sus mensajes, ejecuta también `npm run test:views` desde `mobile/`. Para el transporte ejecuta `swift test --package-path modules/adar-transport` y, desde `mobile/android/`, `./gradlew :adar-transport:testDebugUnitTest`. Tras cambios nativos revisa la compilación sin Metro y los permisos del paquete generado.
- Si cambias el escritorio, ejecuta desde la raíz las pruebas relacionadas y `npm run typecheck` según el [AGENTS.md raíz](../AGENTS.md). Actualiza las decisiones y la guía cuando cambien los acuerdos o los comandos disponibles.
