# Desarrollo y pruebas

[Inicio](../README.md) · [Decisiones](DECISIONES.md) · [Arquitectura](ARQUITECTURA.md) · [Requisitos](PRD.md) · [Capacidades que necesita el Mac](../design/especificacion.html#mac)

## Preparar el entorno

Trabaja desde la raíz de Adar en macOS. El cliente usa Expo 58, React Native 0.88 y React 19. Necesitas un **Development Build** o una compilación con JavaScript incluido. Expo Go carece de los módulos nativos de Adar.

| Entorno | Configuración usada en este proyecto |
| --- | --- |
| Común | Node 24, npm 11, Git y las dependencias de Desktop y Mobile |
| iOS y iPadOS | Xcode 27.3, SDK con las guías de división de iOS 27.1, CocoaPods 1.16.2 y un simulador instalado |
| Android | JDK 17, SDK de Android, `ANDROID_HOME` y `JAVA_HOME` configurados, dispositivo ARM64 o emulador |

```sh
npm ci
npm --prefix mobile ci
npm --prefix mobile run views
```

El identificador móvil es `com.overlayon.adar` en iOS, iPadOS y Android. Se configura en [app.json](../app.json). Para probar con un iPhone personal, selecciona el equipo de desarrollo en Xcode y conserva la firma y los perfiles fuera del repositorio. Usa un proyecto de prueba y revisa antes si el dispositivo ya tiene Adar.

El proyecto mantiene dos archivos de bloqueo. Instala primero la raíz porque aporta las bibliotecas de terminal y editor y los paquetes compartidos. `views` genera el HTML local dentro de `mobile/src/generated/`. Vuelve a generarlo al modificar `mobile/views/`. Los símbolos que iOS dibuja como emoji y los que Android no tiene, como `⏺` y `⏵`, salen de una fuente propia, `assets/AdarSymbols.ttf`, que dibuja `scripts/make-symbols.py`. Los scripts de arranque, compilación local con Expo y comprobación de tipos ya lo hacen.

### Demostración con datos de prueba

Desde la raíz, ejecuta `npm --prefix mobile run demo` en el Mac. El [lanzador de pruebas](../scripts/demo.cjs) compila Desktop y abre `Demo-Adar` con un perfil nuevo, un llavero simulado y un remoto Git local. El proyecto tiene una rama de trabajo, un merge, un commit pendiente de push y un cambio sin preparar. No requiere abrir repositorios propios. La IP, el QR, las comprobaciones del vínculo y los permisos usan el mismo servicio de Desktop que la aplicación.

Activa el acceso en **Settings → Mobile** de la ventana de prueba. Si otro Adar ya está usando el puerto, el segundo no podrá escuchar. En **Custom**, marca solo **Demo-Adar** y conserva **Status and history**. Para leer el diff de `catalogo.ts` añade **Files and diffs** desde el Mac. Amplía los permisos solo si vas a probar la operación correspondiente. Los comandos de una terminal siguen ejecutándose como el usuario del Mac.

Esta sesión es desechable y está pensada para datos ficticios. Evita abrir otros proyectos e introducir credenciales. Termina con **Revoke**, desactiva el acceso y pulsa ⌘Q. Al salir del proceso se retiran los datos temporales del Mac y el móvil puede olvidar el vínculo de pruebas. Para repetir, vuelve a vincular con un QR nuevo.

Para comprobar la primera autorización de cámara, usa un dispositivo de prueba que aún no la haya concedido. Pulsa **Scan the QR code**, acepta el permiso y comprueba que la imagen se mueve dentro del [marco de Adar](../design/movil/M02-escanear.html). Comprueba que la X y **Type the code by hand** cierran la cámara también con texto grande y en horizontal. Sal de la aplicación y vuelve a entrar. Comprueba que se recupera la vista previa y que solo hay una petición para el QR. Repite con acceso denegado y con cámara no disponible. En ambos casos debe quedar accesible el enlace manual. No guardes capturas de invitaciones, códigos o datos de dispositivos.

En el enlace manual, cada dato tiene su propia etiqueta en el Mac. Copia **Tailscale IP** en la dirección del Mac, los seis grupos de **Security fingerprint** en la huella y las ocho cifras de **One-time code** en el código de un solo uso. Después se comparan las seis cifras nuevas. Comprueba también un caso en el que la huella empiece por un dígito.

### Ejecutar

En un terminal de la raíz, ejecuta `npm run dev` para abrir Desktop. El [lanzador de desarrollo](../../scripts/dev.mjs) usa por defecto un perfil aparte en `.adar-dev/` y un llavero simulado en macOS. Trabaja con vínculos y proyectos desechables. Para probar el llavero del sistema hace falta una compilación que lo utilice. En otro terminal, entra en `mobile/` y elige una plataforma.

```sh
cd mobile
npm run ios
```

Para Android utiliza `npm run android` desde `mobile/`. El primer arranque genera los proyectos nativos. Usa `npm run start` para servir cambios de JavaScript a una compilación ya instalada. Los cambios en `modules/` o en la configuración nativa requieren compilar otra vez. Si añades nuevos archivos al módulo Swift, actualiza primero el proyecto con `cd ios && pod install --no-repo-update` desde `mobile/` una vez generado.

El código nativo compartido con el equipo vive en `modules/` y los ajustes de Expo en `app.json`. Los proyectos generados `mobile/ios/` y `mobile/android/` están excluidos de Git. Al cambiar extensiones o permisos nativos, regenera los proyectos desde Expo y revisa las diferencias antes de desechar cambios locales.

El icono de iOS se configura en [Adar.icon](../assets/Adar.icon/) con la [marca vectorial](../../site/public/assets/adar-mark-mono.svg) y fondo Helecho. Conserva el SVG en el catálogo de la app al actualizar la marca. El icono adaptativo de Android usa el mismo color de fondo. Al cambiar la configuración de los iconos, regenera el proyecto y comprueba la pantalla de inicio. Consulta los [formatos de iconos de Expo](https://docs.expo.dev/develop/user-interface/splash-screen-and-app-icon/).

El botón flotante de herramientas de Expo está oculto por defecto para dejar libre la barra de búsqueda y el menú de la terminal. Si ya lo habías activado, puedes ocultarlo desde el menú de desarrollo. [Opciones del cliente de Expo](https://docs.expo.dev/versions/latest/sdk/dev-client/).

Las recargas completas del cliente de desarrollo reinician el estado de JavaScript. Al probar entradas de teclado en Android, dos pulsaciones rápidas de R pueden activar la recarga de React Native, especialmente en un diálogo. Repite esos casos en el cliente sin Metro. Una recarga completa borra los borradores en memoria. Una reconexión normal conserva los que sigan autorizados.

### Compilar sin Metro

Ejecuta estos comandos desde `mobile/`. El paso de generación nativa puede reemplazar el proyecto generado de esa plataforma. Si ya tienes el proyecto actualizado, puedes omitir `prebuild`. Los ejemplos son para probar en un Android ARM64 y en el simulador de un Mac con Apple Silicon.

```sh
npm run views
npx expo prebuild --platform android --no-install
(cd android && NODE_ENV=production ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=2)
```

El APK de Gradle queda en `android/app/build/outputs/apk/release/`. Comprueba la firma con [apksigner](https://developer.android.com/tools/apksigner) y los permisos finales con `aapt2 dump badging`. La plantilla local de Gradle puede usar la clave de depuración también en Release. Para distribuir la app, configura una [firma de distribución](https://developer.android.com/studio/publish/app-signing) y custodia las claves fuera del repositorio.

```sh
npm run views
npx expo prebuild --platform ios --no-install
(cd ios && pod install --no-repo-update)
NODE_ENV=production xcodebuild -workspace ios/Adar.xcworkspace -scheme Adar \
  -configuration Release -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath build/ios -jobs 2 ARCHS=arm64 ONLY_ACTIVE_ARCH=YES CODE_SIGN_IDENTITY=- build
```

Con el simulador de pruebas abierto, instala `build/ios/Build/Products/Release-iphonesimulator/Adar.app` con `xcrun simctl install booted` seguido de esa ruta. Abre Adar con `xcrun simctl launch booted com.overlayon.adar`. La compilación de simulador solo sirve para el simulador. Para usar un iPhone o iPad físico, selecciona el dispositivo y el equipo de firma correspondiente en Xcode.

### Compilar para las tiendas

```sh
eas build --platform android --profile production
eas build --platform ios --profile production
```

En Android, [eas.json](../eas.json) adapta la compilación a la máquina de EAS, que tiene 16 GB de memoria y, en el plan gratuito, un límite de 45 minutos:

- `--max-workers=1` hace que Gradle compile una biblioteca y una arquitectura cada vez.
- [skia-one-by-one.gradle](../scripts/skia-one-by-one.gradle) compila los archivos de React Native Skia de uno en uno. Tres de ellos necesitan entre 2,5 y 3,5 GB cada uno, y `--max-workers` no limita los compiladores que lanza `ninja`.
- Solo se compilan `arm64-v8a` y `armeabi-v7a`, las arquitecturas de los móviles y tabletas. Con `x86` y `x86_64`, las de los emuladores y algunos Chromebook, la compilación podría pasar de los 45 minutos. Con la máquina grande de EAS (`"resourceClass": "large"`, de pago) se pueden quitar los tres ajustes.

### Prueba en un iPhone o iPad

Abre `ios/Adar.xcworkspace` en Xcode, selecciona el esquema Adar, el equipo de desarrollo y el dispositivo autorizado. Con la configuración Release, la app incluye el código JavaScript y se puede probar con Metro cerrado. Comprueba el identificador, la firma y que el perfil incluya el dispositivo. Xcode puede utilizar un perfil de desarrollo con comodín y firmar la app con el identificador concreto de Adar. Consulta las guías de Apple sobre [ejecución en un dispositivo](https://developer.apple.com/documentation/xcode/running-your-app-on-simulated-or-physical-devices) y [perfiles de desarrollo](https://developer.apple.com/documentation/technotes/tn3125-inside-code-signing-provisioning-profiles).

En un teléfono personal, revisa si ya hay una instalación que debas conservar. Deja en manos del propietario el desbloqueo, la autorización de permisos de iOS y la comparación de códigos. Para probar solo la conexión basta un repositorio de demostración con **Status and history**. Revoca el vínculo al finalizar.

**Si la cámara se ve negra incluso en Cámara de Apple**, comprueba primero si está abierta la pantalla del dispositivo físico en Device Hub. Mientras está activa la interacción con **View Screen**, iOS reserva la cámara y el micrófono. Cierra la vista desde el Mac, vuelve a abrir el lector directamente en el teléfono y genera un QR nuevo si ha caducado. Finalizar la sesión desde el propio iPhone también desvincula el dispositivo de Device Hub. [Apple explica el conflicto y la diferencia entre interactuar y emparejar](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub#Handle-camera-and-microphone-access-conflicts-on-physical-devices).

### Probar la conexión

1. Instala Tailscale en el Mac y en el dispositivo y comprueba que la política entre ambos permite TCP 43871. El programa de macOS necesita su CLI. Adar consulta el estado y la identidad de los nodos. La configuración de Tailscale la gestiona el usuario.
2. Abre un repositorio **de prueba** en Desktop. En Settings → Mobile activa el acceso y revisa la IP. Un error de la red, una IP ocupada por otro servicio o un llavero bloqueado deben dejar el servicio inaccesible.
3. Sigue el [recorrido de vinculación](../README.md#cómo-conectarse). Usa la IP, huella y código de Desktop si la cámara no está disponible. Concede solo el estado de una carpeta y comprueba la denegación de los demás datos antes de ampliar el acceso.
4. Si el dispositivo muestra una advertencia de identidad, revisa la IP, el reloj y el certificado del Mac. La opción de restablecer la identidad revoca todos los vínculos. En el caso de falta de red comprueba Tailscale, la alimentación y que Adar continúe abierto.
5. Termina la prueba revocando el dispositivo de prueba y desactivando el acceso si lo activaste solo para esta sesión. El puente de navegador de Desktop y las redirecciones de Metro sirven exclusivamente para desarrollo local.

### Comprobaciones automáticas

Desde la raíz, con las dependencias de ambos proyectos instaladas, ejecuta los comandos pertinentes.

```sh
npm run typecheck
npm test -- src/main/mobile src/main/terminal/manager src/renderer/src/actions/mobileTab
npm run build
npm --prefix mobile run typecheck
npm --prefix mobile test
npm --prefix mobile run test:views
npm --prefix mobile run test:demo
swift test --package-path mobile/modules/adar-transport
(cd mobile/android && ./gradlew :adar-transport:testDebugUnitTest --max-workers=2)
```

Antes de entregar cambios de Desktop ejecuta también `npm test` desde la raíz. Las pruebas del servicio se aíslan en carpetas temporales con HTTPS, WSS, Git y terminales locales. Sustituyen Tailscale y los proveedores externos. Las suites nativas de Swift y Kotlin cubren las direcciones de destino, las credenciales y el formato de las respuestas. La de Swift prueba también la lectura por fragmentos. La de Kotlin comprueba que las peticiones son de un solo envío. Genera `mobile/android/` con Expo antes de ejecutar la tarea de Gradle. Las pruebas del transporte real entre sistemas siguen necesitando una compilación nativa.

En macOS, `test:demo` abre el proyecto temporal en Desktop y comprueba que al inicio solo figure esa carpeta, sin dispositivos vinculados, invitaciones ni servicio activo. Sale sin activar el acceso. La prueba `test:views` ejecuta el HTML empaquetado de xterm.js y CodeMirror en una ventana invisible de Electron con perfil temporal, sin red ni integración con Node en la página. Simula el canal de mensajes nativo. Verifica los cambios de tamaño con teclado, búsqueda, reconexión, conservación de finales de línea, edición simultánea y solo lectura. En Linux requiere una sesión gráfica o una pantalla virtual. En CI, `xvfb-run -a npm run test:views` muestra la ventana dentro de Xvfb para que Chromium siga dibujando los fotogramas. La [integración continua](../../.github/workflows/ci.yml) ejecuta en Linux los tipos, las pruebas del cliente y `test:views`. Las suites de Swift y Kotlin se ejecutan a mano. Completa la verificación en las WebViews de Android e iOS, especialmente con teclado virtual, texto ampliado y cambios de ventana.

## Recorridos de prueba

El [informe de verificación](VERIFICACION.md) recoge los entornos y recorridos ya ejercitados. Separa las simulaciones de proveedor y de red de las operaciones ejecutadas en el Mac.

Registra dispositivo, versión del sistema, condiciones de red y resultado. Distingue las pruebas en simuladores, que pueden utilizar la red del anfitrión, de una conexión entre dos dispositivos físicos con nodos distintos de Tailscale.

| Prueba | Qué hacer | Qué comprobar |
| --- | --- | --- |
| 1. Conectividad | Completar el recorrido de solo lectura que se detalla abajo. Probar HTTPS y WSS en la IP privada del Mac con comprobación del certificado local. Cambiar de Wi-Fi a datos móviles, cortar Tailscale, cerrar la ventana y salir con ⌘Q. | El vínculo respeta el alcance elegido. La app recupera el estado tras un corte y distingue pérdida de red, revocación y versión incompatible. Documentar la configuración necesaria, la privacidad del certificado y los pasos que requieren intervención del usuario. |
| 2. Terminal remota | Probar xterm.js en una WebView local con una sesión de prueba de Claude Code o Codex en el Mac. Probar también Vim, salida rápida, selección, pegado, acentos, teclado virtual y físico, Esc, Ctrl y flechas. | Medir el tiempo desde una pulsación hasta su reflejo en pantalla. El cursor sigue visible, la sesión correcta recibe las teclas y el Mac recupera el control al instante. Tras un corte, la salida se recupera sin duplicados o se señala el tramo ausente. Si la experiencia falla, comparar con una vista nativa. |
| 3. Grafo de Git | Generar un repositorio de **100.000 commits** con [el generador de Desktop](../../scripts/make-big-repo.mjs) en una carpeta de prueba. Combinar el algoritmo de carriles compartido con Skia, paginación y filas virtualizadas. | Medir tiempo hasta el primer dibujo, memoria y fluidez al desplazarse. Seguir ambos padres de un merge, cambiar de rama visible y cargar más historial sin perder selección, continuidad de carriles ni posición. |

Para la segunda prueba, empezar observando la salida y probar la escritura solo en una sesión de prueba autorizada, con control exclusivo y las protecciones del Mac.

1. Toca una shell de prueba y espera el teclado. Comprueba que coincidan el proyecto y la sesión, y que se vea la línea que escribes. Escribe una línea de prueba inocua con mayúsculas y espacios. Prueba Intro en el teclado y en la barra, también después de editar una palabra completa. Compara el resultado exacto en el Mac.
2. En un agente de prueba, escribe dos líneas separadas con el Intro del teclado y pulsa «Send». Debe recibir un solo mensaje. Pídele algo que necesite permiso: el botón debe pasar a «Enter» sin color y seguir así al bajar por el menú con ↓. Repite enviando con la última palabra aún subrayada por el teclado. Comprueba los atajos y la cancelación de Ctrl y Alt. En Android oculta el teclado con Atrás y vuelve a abrirlo tocando la terminal. Repite tras abrir y cerrar antes una hoja, como la de iniciar un agente.
3. Ensaya en una shell un pegado con varias líneas y salto final. Cancela el diálogo y verifica que nada llegue al Mac. Repite escribiendo en el Mac durante la confirmación. En un agente, el mismo pegado entra sin preguntar y no se envía.
4. En una sesión larga de Claude Code a pantalla completa, sube por la conversación despacio y con un impulso. El texto debe seguir al dedo y «Go to the end» debe volver al final. Repite tras más de diez minutos de trabajo del agente, con el Mac bloqueado y en `less`. Con un permiso pendiente, la solicitud debe seguir en pantalla.
5. Repite al iniciar la app en frío y con carga en el dispositivo. Para localizar retrasos, mide el tiempo desde la pulsación hasta el eco visible y comprueba la secuencia recibida con datos sintéticos. Evita registrar texto, portapapeles o salida de terminal.

En el editor **CodeMirror 6**, prueba composición de texto, selección, búsqueda, reemplazo, deshacer y guardado simultáneo con un agente. Comprueba que la comparación de versiones conserva ambas propuestas. En la vista web externa, prueba el cambio de origen y el bloqueo de archivos y descargas.

## Primer caso de principio a fin

Usa los datos ficticios del PRD, sección 18. En el MacBook de Ane hay dos proyectos llamados `api` y un worktree `Tienda / api-pagos` en la rama `feature/pagos`. Comparte solo ese worktree con «Status and history». Un agente está esperando una respuesta.

| Paso | Trabajo en el Mac | Trabajo en el móvil | Referencia |
| --- | --- | --- | --- |
| 1. Activar | Empezar desactivado. Verificar Tailscale y mostrar el estado de reposo y corriente. | Explicar requisitos y detectar si falta conexión. | [M01](../design/mac/M01-encendido.html) · [M02](../design/movil/M02-preparar.html) |
| 2. Vincular | Emitir un QR o código temporal, comparar los dos dispositivos y confirmar el alcance. | Escanear o introducir el código y esperar la decisión. Cubrir caducidad, rechazo y reutilización. | [Recorrido 1](../design/recorridos.html#r1) |
| 3. Consultar | Devolver solo los datos autorizados. Filtrar también eventos, resultados de búsqueda y totales. | Mostrar el proyecto, su rama y el agente pendiente. El detalle explica por qué se responde en el Mac. | [Proyectos](../design/movil/P01-proyectos.html) · [Agentes](../design/movil/M02-solo-estado.html) · [Detalle](../design/movil/M02-solo-estado-agente.html) |
| 4. Recuperar | Mantener el servicio al cerrar la ventana. Al salir de Adar, cerrar la conexión. | Mostrar la hora de la última lectura, reconectar, verificar el acceso y actualizar las novedades. | [M05](../design/movil/M05-perdida.html) · [M06](../design/movil/M06-ultima-visita.html) |
| 5. Revocar | Cortar el acceso de ese dispositivo, incluidas las suscripciones abiertas. | Retirar los datos y pedir una nueva vinculación. Probar también una revocación mientras el móvil está sin red. | [Recorrido 8](../design/recorridos.html#r8) |

### Criterios de aceptación

- [ ] Con acceso desactivado o sin Tailscale, el dispositivo no puede leer proyectos. Un código caducado o consumido no abre una sesión.
- [ ] El servicio solo escucha en la IP de Tailscale. El móvil comprueba la huella antes de enviar el código y las credenciales. Cancelar retira la solicitud pendiente. Una aprobación sin confirmar caduca. Desactivar Adar deja intactos los otros servicios de la red.
- [ ] Con el alcance del ejemplo solo aparece `Tienda / api-pagos`. Una petición directa por otro proyecto se rechaza en el Mac. No se recibe contenido de archivos, salida, comandos ni acciones de escritura.
- [ ] Una novedad actualiza el contador del agente correcto. Al recuperar la red se confirma la situación actual sin duplicar avisos ni reenviar acciones.
- [ ] Cerrar la ventana conserva la sesión. ⌘Q la interrumpe. Una versión incompatible indica qué dispositivo actualizar.
- [ ] Revocar en línea retira los datos. Tras una revocación sin red, el primer intento de reconexión invalida el acceso antes de recuperar contenido.
- [ ] La misma selección se conserva al girar, plegar o pasar de tres paneles a uno. El lector de pantalla identifica el proyecto y explica el permiso que falta.

### Pruebas al habilitar escrituras

- [ ] Cortar la red tras enviar una operación y antes de recibir su respuesta. Consultar el mismo identificador al volver. Probar los casos en curso, completado, fallo confirmado y resultado desconocido. Comprobar que recibir dos veces el mismo identificador no ejecuta dos veces la acción.
- [ ] Simular un [push sin confirmar](../design/recorridos.html#t6) y una [revisión parcial](../design/recorridos.html#t7). Conservar el commit y excluir del reintento las respuestas ya publicadas.
- [ ] Retirar el control de una terminal durante una ráfaga de salida. Comprobar que la misma sesión vuelve a lectura, que se descartan las teclas pendientes y que recuperar la salida nunca genera entrada en el Mac.

## Dónde encaja en el escritorio

El [servicio móvil](../../src/main/mobile/) vive en el proceso principal. Mantén el puente web de desarrollo local y valida únicamente las [operaciones tipadas del contrato móvil](../../packages/mobile-protocol/). La administración del servicio está reservada a la ventana principal del Mac.

| Área | Código existente que conviene leer | Qué verificar |
| --- | --- | --- |
| Ciclo de vida y ajustes | [Arranque y cierre](../../src/main/index.ts) · [Ajustes](../../src/main/system/settings.ts) | Activación, conectividad privada, energía, vínculos y revocación. |
| Contrato y alcance | [Tipos](../../src/shared/types.ts) · [API de escritorio](../../src/shared/api.ts) · [Panel del Mac](../../src/main/menuBar.ts) | Definir un contrato móvil versionado y filtrar por dispositivo y carpeta. El panel ilustra cómo limitar datos para otra vista. |
| Proyectos y grafo | [Backend](../../src/main/backend.ts) · [Lecturas de Git](../../src/main/git/read) · [Disposición del grafo](../../src/renderer/src/components/graph/layout.ts) | Recuperar solo proyectos autorizados y conservar el commit seleccionado durante la paginación. |
| Terminales y agentes | [Gestor](../../src/main/terminal/manager.ts) · [Señales](../../src/shared/terminal.ts) · [Reapertura](../../src/main/terminal/reopen.ts) | Separar estado, salida y control exclusivo. Exigir una petición verificable para responder a un agente. |
| Archivos y Git | [Archivos](../../src/main/files.ts) · [Contexto Git](../../src/main/git/context.ts) · [Operaciones de la interfaz](../../src/renderer/src/actions/git.tsx) | Comprobar rutas, versiones, permisos y confirmaciones en el Mac, incluso con la ventana cerrada. |
| Publicación | [Proveedores](../../src/main/hosting) · [Revisiones](../../src/shared/review.ts) | Comprobar por operación qué recibió el proveedor, incluidos éxitos parciales. Mantener las credenciales en el Mac. |

## Regresión por área

Comprueba los siguientes flujos al cambiar los módulos afectados. Usar las variantes de error de cada recorrido y los criterios del PRD, sección 19.

| Funcionalidad | Qué demostrar |
| --- | --- |
| [Grafo](../design/recorridos.html#r4) | Seguir el segundo padre de un merge y volver al mismo punto sin mover HEAD. |
| [Agentes](../design/recorridos.html#r2) y [terminal](../design/recorridos.html#r3) | Evitar decisiones duplicadas y detener la entrada cuando el Mac recupera el control. |
| [Edición y publicación](../design/recorridos.html#r5) y [conflictos](../design/recorridos.html#r6) | Guardar por versión, preparar líneas y recuperar una operación interrumpida sin repetirla. |
| [Sincronización](../design/movil/C02-push.html) | Con dos remotos locales de prueba, cambiar la dirección de escritura mientras está abierta la confirmación. La hoja debe cerrarse, las referencias deben quedar intactas y el nuevo destino debe requerir una revisión. Comprobar los dos destinos con texto ampliado y el botón de cerrar en horizontal y con el Duo cerrado. |
| [Revisiones](../design/recorridos.html#r7) | Distinguir notas privadas de publicaciones, verificar resultados parciales y bloquear un merge obsoleto. |

Desde el primer flujo, probar las distribuciones compacta, intermedia y expandida. Repetir [plegado](../design/recorridos.html#r9) y [multitarea en tableta](../design/recorridos.html#r10) al incorporar terminal, grafo y diff.
