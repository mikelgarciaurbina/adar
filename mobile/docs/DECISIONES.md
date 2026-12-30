# Decisiones de Adar Mobile

[Inicio](../README.md) · [Arquitectura](ARQUITECTURA.md) · [PRD](PRD.md) · [Especificación v4](../design/especificacion.html) · [Guía de desarrollo](DESARROLLO.md)

Estas decisiones describen el producto acordado. El [PRD](PRD.md) desarrolla cada función y la [galería](../design/index.html) muestra sus estados. Las letras A y B ordenaron el trabajo de diseño. Ambas forman parte del alcance.

## Decisiones técnicas

| Decisión | Por qué la tomamos |
| --- | --- |
| **React Native + Expo + TypeScript** para iOS, iPadOS y Android | Mantener una sola aplicación móvil, aprovechar la experiencia del equipo con React y compartir lógica de escritorio. Las compilaciones locales de desarrollo permiten incorporar Swift y Kotlin cuando sea necesario. |
| **`com.overlayon.adar` en iOS, iPadOS y Android** | Seguir la convención de las apps de Overlayon. La app de escritorio conserva `dev.adar.gitclient`. |
| **Un repositorio para Desktop y Mobile** | Extraer progresivamente contratos, algoritmo del grafo y funciones puras con sus pruebas. Mantener la interfaz móvil adaptada al tacto y al espacio disponible. |
| **React Native Skia** para el grafo | Conservar el cálculo de carriles de Desktop y dibujar en móvil las filas visibles con sus nodos, referencias y merges. |
| **Servicio móvil en el proceso principal de Electron** | Aprovechar las sesiones y el backend del Mac aun sin ventana abierta. Limitar la API remota a operaciones expresamente autorizadas. |
| **HTTPS y WSS sobre Tailscale** | Separar las consultas y operaciones verificables de los eventos y la terminal en directo. Usar JSON tipado para el control y datos binarios para la terminal. |
| **IP privada de Tailscale** | El QR incorpora la dirección y la huella del certificado local. Se prescinde de Tailscale Serve, MagicDNS, certificados públicos, DNS propio y publicación del nombre del Mac. |
| **Identidad revocable por dispositivo** | Autorizar cada móvil de forma independiente de la red. Guardar la credencial de vínculo en Expo SecureStore y conservar las credenciales de los proveedores en el Mac. |
| **Recuperación por operación y por sesión** | Un identificador por operación permite consultar qué ocurrió después de un corte. Las secuencias de salida permiten recuperar la parte disponible de la terminal sin duplicarla. |

La [arquitectura](ARQUITECTURA.md) detalla las bibliotecas elegidas, el reparto entre canales, la protección de los datos y las rutas previstas en el repositorio.

## Dónde vive el trabajo

| Decisión | Motivo y consecuencia |
| --- | --- |
| **El Mac es el primer anfitrión.** | El móvil se conecta a Adar Desktop y usa los mismos repositorios, worktrees, procesos y cuentas. Git y los agentes se ejecutan en el Mac. Cada dispositivo navega por su cuenta. Quedan fuera el escritorio remoto y la copia local del repositorio. |
| **El acceso vive dentro de Adar Desktop.** | Basta con tener Adar en ejecución. Cerrar la ventana o bloquear la pantalla permite seguir conectado. Salir con ⌘Q termina el acceso y las terminales. Prescindimos de un daemon independiente. |
| **El Mac debe estar despierto.** | El usuario puede activar «Prevent idle sleep while sharing» y limitarlo con «Only on power adapter». Mostrar el efecto actual y el consumo [con batería](../design/mac/M01-bateria-despierto.html). La pantalla puede apagarse. Cerrar la tapa o elegir Reposo puede cortar la sesión. Despertar el Mac a distancia queda fuera. |
| **Tailscale es obligatorio en ambos extremos.** | El acceso se activa expresamente en [Settings → Mobile](../design/mac/M01-apagado.html) y solo funciona por la red privada. Si deja de estar disponible, interrumpir el acceso. Sin alternativa por LAN, puertos públicos ni servidores o cuentas de Adar. |
| **Los avisos se muestran dentro de la app.** | Con la app visible y conectada, los eventos actualizan listas, contadores y avisos. Al volver, consultar el estado y resumir [lo ocurrido desde la última visita](../design/movil/M06-ultima-visita.html). Se aplazan el push y las notificaciones locales del sistema. Evitar pedir permiso de notificaciones. |

Al volver a abrir Adar tras ⌘Q, distinguir una [conversación reanudada](../design/movil/M05-reabierto-comprobando.html) de una [terminal nueva](../design/movil/M05-terminal-nueva.html). Solo las conversaciones compatibles pueden reanudarse según los ajustes del Mac. Comprobar de nuevo las solicitudes que sigan pendientes.

## Quién autoriza cada acción

Tailscale proporciona conectividad. **El Mac comprueba el vínculo, la carpeta y el permiso en cada operación y al entregar datos o eventos.** También filtra búsquedas y contadores. El móvil puede tener varios equipos vinculados y uno activo a la vez.

1. El Mac ofrece un [QR temporal de un solo uso](../design/mac/M01-qr.html) o bien la IP privada, la huella y un código manual. La oferta dura dos minutos y admite cinco intentos fallidos. Tras la solicitud hay cinco minutos para comprobar el código de seis cifras y aprobar el vínculo.
2. En el Mac se [eligen carpetas y permisos](../design/mac/M01-verificar.html) y se acepta o rechaza el dispositivo. Hasta la aceptación, el móvil solo muestra los datos necesarios para verificar el vínculo.
3. Cada dispositivo tiene su propia clave y se puede revocar por separado. Desconectar mantiene el vínculo. Olvidar el equipo lo retira del móvil. Desactivar el acceso en el Mac corta todas las conexiones.

La vinculación empieza sin proyectos marcados. En **All projects**, **Select all projects** selecciona los proyectos disponibles y las terminales de grupo. En **By group** se puede elegir cada grupo por separado, incluidos los proyectos sin grupo. Al añadir una carpeta solo se propone **Status and history**. Un proyecto que aparezca después queda fuera hasta que lo elijas. Los permisos de un dispositivo ya vinculado se conservan al abrir el editor.

Los tres controles rápidos afectan solo a los elementos seleccionados. Una raya indica que el permiso se aplica en parte.

- **Read** incluye archivos, diffs y salida de terminal. Al quitarlo se vuelve a **Status and history**.
- **Edit** permite editar y añade la lectura de archivos necesaria.
- **Run & publish** incluye Git, publicación con la cuenta del Mac, agentes, control de terminales y su salida. Antes de activarlo, el Mac pide una confirmación para toda la selección afectada. Cancelarla conserva los permisos anteriores.

En **Custom** se ajustan los ocho permisos por carpeta. Cambiar de vista conserva los ajustes. **Review access** permite comprobar las rutas y los permisos antes de aprobar el vínculo o guardar los cambios. La [matriz de permisos](../design/especificacion.html#permisos) detalla las vistas bloqueadas.

| En el móvil | En Settings → Mobile → Access del Mac | Qué habilita |
| --- | --- | --- |
| Estado e historial | Status and history | Estado de agentes, ramas, commits, nombres y recuentos en las carpetas elegidas. |
| Archivos y diffs | Files and diffs | Contenido de archivos y cambios. Puede incluir secretos. |
| Salida de terminal | Terminal output | Texto de sesiones, que también puede incluir secretos. |
| Editar archivos | Edit files | Crear, guardar y descartar cambios. |
| Usar Git en el Mac | Use Git on this Mac | Preparar, hacer commit y operar sobre el repositorio. Git puede ejecutar hooks. Publicar requiere permiso propio. |
| Publicar con la cuenta del Mac | Publish as you | Push, comentarios, revisiones y fusiones en el proveedor. Indicar la cuenta y el destino antes de confirmar. |
| Dirigir agentes | Direct agents | Iniciar agentes con las herramientas y los permisos que tienen en el Mac. |
| Controlar terminales | Control terminals | Abrir una shell y, con permiso de salida, escribir en las terminales. [Advertir del riesgo](../design/mac/M01-control.html) de acceder a lo que alcanza el usuario del Mac, incluso fuera de la carpeta compartida. |

Para responder a un agente se necesitan **Direct agents**, **Terminal output** y **Control terminals**. Compartir código de un archivo o del diff requiere también **Files and diffs**. Para enviar una imagen al Mac hace falta **Edit files**. Si falta un permiso, el móvil muestra el nombre del interruptor del Mac. Cada grupo de terminales tiene cuatro permisos posibles, los de estado, salida, agentes y control. Los permisos del grupo y los de sus carpetas son independientes.

Al retirar la escritura, pasar a lectura mientras siga permitida. Al retirar la lectura de un contenido o carpeta, borrar también su copia en memoria y sus ediciones pendientes. Al [revocar el dispositivo](../design/movil/M05-revocado.html), retirar todos los datos de ese Mac e invalidar el vínculo. Una operación ya aceptada en el Mac puede terminar allí.

La confianza en repositorios, la configuración de credenciales, los secretos y las solicitudes del sistema se resuelven en el Mac. El móvil debe indicar cómo continuar allí.

## Qué ocurre si cambia el estado

| Situación | Comportamiento acordado |
| --- | --- |
| Se pierde la conexión o la app pasa a segundo plano | Soltar el control de entrada. Sin conexión, identificar la última lectura autorizada por su hora. Al volver, actualizar equipo, permisos, sesión y operaciones antes de actuar. Nunca poner teclas, órdenes ni decisiones en cola para reenviarlas. |
| Se escribe a la vez en el Mac | Solo un teclado escribe en cada terminal, para que no se mezclen letras de dos sitios. El móvil lo pide al tocar la terminal o una tecla, sin avisar ni preguntar. Lo que se escribe en el Mac tiene prioridad. El móvil cierra su teclado y muestra «Someone is typing on the Mac». Otro toque sigue escribiendo. Salir de la vista deja vivo el proceso. Cerrar la terminal en el Mac requiere confirmación. |
| Dos personas responden a un agente | Solo vale la primera respuesta a la solicitud vigente. Una señal de espera o texto impreso por la terminal no permite aprobar nada. Sin solicitud verificable, ofrecer la terminal si hay permiso o continuar en el Mac. |
| Cambia un archivo, el índice o una referencia | Comprobar la versión o el SHA observado antes de escribir. Ante cambios concurrentes, comparar y volver a confirmar. Conservar en memoria las ediciones pendientes mientras siga autorizado leerlas. |
| Se corta la red al publicar | [«Unconfirmed»](../design/recorridos.html#t6) se mantiene en todas las vistas. «Reconnect» recupera la red. Comprobar el resultado de la operación en el Mac y el proveedor antes de ofrecer repetir. Conservar el commit y [excluir lo ya publicado](../design/recorridos.html#t7). |
| Llega otro commit antes del merge | Bloquear la fusión. [Mostrar los dos SHA y los bloques nuevos](../design/recorridos.html#t8). Una comprobación obligatoria fallida sigue bloqueando el merge. |

### Revisar y publicar

- **Revisión privada.** La comparación incluye archivos sin commit. El Mac vuelve a leerla al terminar. Si la rama, la base, el commit o los cambios locales se movieron, vuelve al diff. Las notas y el texto preparado se mantienen en memoria y separados por proyecto y rama.
- **Mensaje al agente.** Se escribe directamente en su terminal. El Intro del teclado añade una línea y el botón «Send» envía. Las notas de una revisión, las líneas de un diff y las imágenes entran en ese mismo mensaje, donde se corrigen y completan. Si el agente está ocupado o acaba de arrancar, esperan encima de la barra hasta pulsar «Add». Nada se envía sin «Send». Mientras el agente muestra un permiso o una pregunta, el botón es un «Enter» neutro: en su menú el retorno acepta la opción marcada aunque haya texto escrito, y no envía ningún mensaje. Sigue así si solo se mueve por el menú o escribe. Una nota añadida sigue siendo privada. «Added to the agent’s message» confirma que el Mac la colocó en la terminal. Adar no deduce si el agente la leyó. Así lo muestran los diseños [T01](../design/movil/T01-escribir.html), [T02](../design/movil/T02-agente.html) y [A03](../design/movil/A03-en-espera.html). Los pasos anteriores, tomar el control y preparar el mensaje aparte, se retiraron el 30 de diciembre de 2026 porque escribir a un agente es lo que más se hace en la app.
- **Teclas de la terminal.** La barra tiene solo lo que se usa siempre: «Write», las imágenes, el ajuste al ancho y «Send». Esc, Tab, Ctrl, Alt, las flechas y las demás se despliegan encima con el botón «Keys». Se despliegan solas mientras un agente muestra un menú sin tarjeta, porque se contesta con ellas. Con el teclado abierto, o con poca altura, ocupan una sola fila. El 30 de diciembre de 2026 sustituyó a la fila única del diseño [T01](../design/movil/T01-escribir.html), que tenía demasiados botones.
- **Subir por una conversación.** Claude Code a pantalla completa guarda su propio historial y la terminal solo tiene lo que se ve. Al llegar al borde, el dedo mueve ese historial como la rueda del ratón en el Mac. Hace falta el permiso para escribir en la terminal. Con solo lectura se ve lo que el programa muestra en ese momento. La vista del Mac y la del móvil son la misma, así que la conversación se mueve en los dos.
- **Revisión en el proveedor.** «Mark as read» afecta a la bandeja. «Viewed» se refiere a un archivo. Solo «Mark version as reviewed» en Archivos habilita aprobar, solicitar cambios o fusionar esa comparación. «Only what is new» parte de la última comparación revisada en esta sesión, siempre que se mantengan el origen y la base y que el commit anterior sea un antepasado.
- **Destino.** Comprueba el repositorio, el proveedor, la cuenta del Mac y el número de solicitud al publicar. Adar comprueba también la rama, el fork y las versiones de origen y destino. Los comentarios en hilos se envían por separado. Tras una publicación parcial comprueba qué recibió el proveedor. Las notas ya identificadas allí salen de la lista de pendientes.

## Cómo se adapta la interfaz

- **Inglés y Basoa** en iOS, iPadOS y Android, desde el 30 de diciembre de 2026. La interfaz usa el mismo idioma y los mismos términos que Desktop. Las maquetas conservan sus textos en español. Mismas tareas según permisos en teléfono, iPhone Duo, plegables Android, iPad y tabletas Android.
- **Dos niveles de navegación.** En el equipo, Agentes, Proyectos y Revisiones. En el proyecto, Terminal, Grafo, Cambios y Archivos. [Atrás](../design/mapa.html) conserva el origen, la posición y el borrador.
- **Uno, dos o hasta tres paneles** según espacio útil, teclado, escala del texto y pliegue. Al reducir espacio se conserva el último panel activo. Al ampliarlo se recuperan los demás sin abrir otra sesión ni repetir acciones. Cubrir tacto, teclado físico, puntero y lector de pantalla.

## Decisiones de implementación

- **Red privada.** El servicio comprueba la IP de Tailscale, la interfaz de túnel y la identidad del nodo. El móvil usa un módulo local en Kotlin y Swift para comprobar el certificado tanto en HTTPS como en WSS. El Mac cifra la clave con el llavero. La renovación explícita del certificado o un cambio de identidad del Mac exige vincular otra vez.
- **Terminal y editor.** xterm.js y CodeMirror 6 se empaquetan con la app. Cada uno tiene una WebView local con acceso a red bloqueado. La navegación a páginas externas tiene otra vista y otra política.
- **Solicitudes de agentes.** En el Mac se puede activar **Answer live requests** para las nuevas sesiones del lanzador Claude Code. Las respuestas dependen de la solicitud vigente, de los permisos y del agente. Para el resto de agentes se utiliza su terminal. Una alerta o una cadena impresa por un programa nunca habilita una aprobación.
- **Compatibilidad.** Protocolo v1. El proyecto genera aplicaciones con mínimos de iOS y iPadOS 16.4 y Android API 24. Los mínimos de compilación deben distinguirse de las versiones probadas.

## Validación pendiente

- **Dispositivos físicos.** Medir latencia y consumo por Wi-Fi y datos móviles en dos nodos distintos de Tailscale, incluida la transición entre redes. Validar composición de texto, teclado, cámara y lector de pantalla en las versiones mínimas y actuales.
- **Diseño en dispositivos reales.** Validar los [umbrales de distribución y el pliegue](../design/especificacion.html#distribuciones). Las medidas del iPhone Duo son provisionales. Comprobar también [entrada por pendientes, grafo vertical, control de terminal y destino de comentarios](../design/especificacion.html#validar).
