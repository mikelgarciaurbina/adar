# Verificación de Adar Mobile

[Inicio](../README.md) · [Guía de desarrollo](DESARROLLO.md) · [Recorridos del PRD](PRD.md#19-recorridos-de-validación)

**Cliente 0.1.0, protocolo v1.** Estas comprobaciones de desarrollo se hicieron en un Mac con Apple Silicon. Se usaron perfiles temporales, repositorios de prueba y terminales aisladas. Los datos no proceden de cuentas de clientes. Las sesiones y las operaciones de Git sí se ejecutaron en el Mac. Entonces la app estaba en español, y los textos citados son los de esa versión. Pasó a inglés el 30 de diciembre de 2026.

## Qué se ha probado

| Entorno | Alcance |
| --- | --- |
| Adar Desktop en macOS | Ventana principal de Electron con perfil y llavero de prueba, ajustes de Mobile, permisos, control compartido de terminal, cierre de ventana y salida de la aplicación. |
| Servicio de Mobile | Mismos módulos del proceso principal en pruebas automatizadas y en una instancia aislada con repositorios, sesiones y proveedor de revisiones de prueba. |
| iOS e iPadOS | Simuladores de iPhone 17 e iPad Pro de 11 pulgadas con iOS/iPadOS 27.0 e iPhone Duo con iOS 27.1. |
| iPhone 16 Pro físico | Se instaló y arrancó Adar con el identificador `com.overlayon.adar`, firma de desarrollo y JavaScript empaquetado. El usuario completó el enlace manual con el proyecto de prueba y confirmó el enlace por QR en una segunda sesión. En la primera se verificó en el Mac que solo se concedió estado e historial. Al cerrar las pruebas se comprobó que no quedaran vínculos ni un puerto abierto. |
| Android | Emuladores ARM64 de teléfono, Pixel 9 Pro Fold y tableta en Android 15 (API 35). |
| Red | HTTPS y WSS en la IP privada de Tailscale del Mac con los dispositivos virtuales. Se probaron también los dos métodos de vinculación desde otro nodo de Tailscale con un iPhone físico. No se activaron Serve ni Funnel. |
| Integraciones | Git con remotos locales. La PR de ejemplo usa un proveedor simulado. Claude Code se probó también con el ejecutable real, una respuesta de modelo local preparada y datos desechables. No se publicaron comentarios ni cambios en servicios de terceros. |

La tabla recoge ejecuciones del proceso de desarrollo. Algunos casos se probaron en compilaciones de depuración y otros con JavaScript empaquetado. Cada fila resume lo observado en uno o más entornos. Queda por repetir la matriz completa en teléfonos, tabletas y plegables físicos.

### Lector integrado de Adar (M02)

La vinculación en el iPhone físico de la tabla anterior se hizo con el lector de Apple a pantalla completa. Tras recuperar el [visor de Adar](../design/movil/M02-escanear.html), se verificaron en un simulador de iPhone Duo el permiso denegado, la cámara no disponible, el reintento, la X y la entrada manual. Queda por repetir la lectura con la cámara trasera de un iPhone físico.

En Android se comprobó la vista previa con cámara virtual en vertical, en horizontal, con texto ampliado y en tamaño de tableta. La sesión de cámara se cerró al pasar a segundo plano y al abrir el formulario manual. Al volver al primer plano desde el lector se inició una sesión nueva. El lector detectó un QR de prueba ajeno a Adar, cerró la cámara y mostró «Este QR no pertenece a Adar».

## Recorridos

| Recorrido | Evidencia observada |
| --- | --- |
| [1. Vincular](../design/recorridos.html#r1) | Una oferta vencida se rechazó. Se leyó el QR de Adar con la cámara virtual de Android y con el lector de Apple en un iPhone físico. En los dos sistemas se probó la introducción manual, se compararon las seis cifras y se concedió el acceso desde el Mac. Un permiso de lectura deja el teclado en el Mac. |
| [2. Responder](../design/recorridos.html#r2) | Al volver a la app, «Desde tu última visita» llevó a la sesión pendiente. Se abrieron las solicitudes de dos sesiones, se inspeccionaron cambios y se rechazó una decisión ya resuelta. Desde iPhone se respondió a una pregunta de Claude Code y se verificó la respuesta recibida por el proceso. Se ensayaron por separado permitir y denegar la creación de un archivo temporal. |
| [3. Terminal](../design/recorridos.html#r3) | Se introdujeron comandos, acentos y pegados con varias líneas. Se abrió la línea 42 desde la salida. Se probaron Vim, el desplazamiento con salida continua, la recuperación con historial recortado y el control devuelto desde el Mac. |
| [4. Seguir una rama](../design/recorridos.html#r4) | En tableta se recorrió el segundo padre de un merge, se compararon las versiones y se volvió al grafo sin cambiar de rama. También se abrió un repositorio de más de 100.000 commits. |
| [5. Editar y publicar](../design/recorridos.html#r5) | Se editó la línea 42. Se retiró el archivo de pruebas y se comprobó en el índice que solo entraron las tres líneas elegidas. Se canceló un commit bloqueado por un hook. En el push se simularon cortes antes y después del envío y se comprobó el destino sin repetir una publicación confirmada. |
| [Sincronización y destinos](../design/movil/C02-push.html) | Se probó el seguimiento de ramas en remotos con barras, nombres solapados y nombres que solo se distinguen por mayúsculas. Se comprobó un push entre direcciones de lectura y escritura distintas, la negativa a forzarlo, la hora de fetch y la conservación del push cuando falla el seguimiento. Un fetch de Android se reflejó en el iPhone Duo simulado. Al cambiar la dirección de escritura en el Mac, ambos dispositivos cerraron la confirmación y exigieron revisar el destino. Los dos repositorios de prueba conservaron sus referencias. |
| [6. Resolver un conflicto](../design/recorridos.html#r6) | Se compararon las versiones, se editó el resultado y se canceló la confirmación de abortar. Se llevaron a término un merge y un rebase en repositorios temporales. |
| [7. Revisar](../design/recorridos.html#r7) | Se separaron las notas para un agente de los comentarios de la PR 84. Al cambiar el commit revisado se rechazó el merge. Tras una publicación parcial se identificó el primer comentario y se publicó solo el segundo. |
| [8. Desconectar](../design/recorridos.html#r8) | Cerrar la ventana dejó viva la shell de prueba y se continuó escribiendo desde Android. Al salir de Adar se cerró el puerto. Tras abrir de nuevo se distinguió el proceso nuevo. Revocar retiró el contenido autorizado del dispositivo. |
| [9. Plegar y desplegar](../design/recorridos.html#r9) | Con dos agentes de prueba se cambió de postura con un texto sin enviar. Se verificaron la sesión, el borrador y la posición de inserción. Se probó también el teclado al variar la bisagra. |
| [10. Redimensionar](../design/recorridos.html#r10) | En tableta se redujo la ventana de tres paneles a uno y se volvió a ampliar. En Android se comprobó que la línea 1400 de un diff de 1526 seguía visible. En iPad se comprobó la selección de la línea 42 al cambiar el tamaño de la ventana. |

El 30 de diciembre de 2026 se recorrió desde un simulador de iPhone Duo cerrado, con iOS 27.1, una conversación de Claude Code real a pantalla completa con un modelo local preparado. Se subió hasta el principio con la terminal en 80 × 24, el tamaño que tiene antes de que el Mac la muestre, y se recorrió también en 120 × 60. Se probaron además una sesión cuyo primer dibujo ya no se conservaba, «Go to the end», `less`, y escribir en el Mac durante la inercia. Las teclas se vieron plegadas, desplegadas, con el teclado abierto, en los dos temas y con texto ampliado. Los deslizamientos se enviaron como eventos táctiles a la vista. Queda por probar con el dedo en un teléfono físico, en Android y en un iPad, también con trackpad.

En el simulador de iPhone Duo se vinculó la app directamente con la ventana de ajustes de Desktop. Se concedieron permisos de lectura y, después, control de una terminal de prueba. Con el dispositivo cerrado, parcialmente abierto y desplegado se comprobó la sesión, la devolución de control al Mac y la revocación del acceso. Se usaron tanto el teclado del simulador como los eventos de teclado de las pruebas de interfaz.

Se probaron también la identidad de Git limitada al proyecto, la inicialización de una carpeta, worktrees y su restauración, stashes, limpieza de ramas, submódulos con errores parciales, adjuntos, navegación web aislada, temas claro y oscuro, texto ampliado y el desbloqueo local con el PIN del emulador Android.

En el iPhone físico, la cámara mostró una vista en negro tanto en Adar como en Cámara de Apple, con el indicador verde encendido. Tras cerrar la vista de la pantalla en Device Hub desde el Mac, el usuario confirmó que volvió la imagen y completó la vinculación por QR. [Apple documenta que la interacción remota puede dejar la cámara sin imagen](https://developer.apple.com/documentation/xcode/interacting-with-your-app-in-device-hub#Handle-camera-and-microphone-access-conflicts-on-physical-devices). En el simulador de iPhone Duo se distinguieron el permiso denegado y la cámara no disponible. En ambos casos se comprobó la salida al enlace manual.

En Electron se comprobó que la IP, la huella y el código se mostraran en filas independientes en la ventana de vinculación. Con datos ficticios se verificaron los temas claro y oscuro en anchuras de 292, 385 y 695 puntos. Apple Vision decodificó las tres imágenes del QR.

### Confirmaciones y proyectos con nombres repetidos

Se probaron dos repositorios llamados `api`, ambos en la rama `feature/pagos`. Las confirmaciones de Android distinguieron `Tienda / api` de `Reservas / api`. En el iPhone Duo plegado se comprobó el destino al redactar, confirmar y ver el resultado del commit. Git confirmó que entraron solo las diez líneas del README de Tienda. Se verificaron también el mensaje, el commit padre y el contenido del archivo. El remoto y el estado de Reservas, incluidos su índice y los archivos sin seguimiento, se mantuvieron intactos.

En otra prueba se modificó el índice desde el Mac mientras estaba abierta la confirmación de un commit parcial. La app la cerró y conservó el mensaje para revisar la selección. Se comprobó que el árbol del commit coincidía con el índice revisado y que los cambios restantes seguían sin preparar. El nuevo commit apareció en el grafo de Android.

En Android se reunieron los dos proyectos en un mismo grupo local. La lista y la confirmación de fetch indicaron el grupo original del Mac y el iPhone Duo mantuvo su organización independiente. Al retirar el permiso de Git desde el Mac con la confirmación abierta, Android cerró el diálogo y desactivó el botón. Tras revocar ambos dispositivos, los dos mostraron «Acceso revocado» y dejaron de mostrar los proyectos. El servicio terminó sin dispositivos ni control de terminal activo y se comprobó el cierre del puerto de pruebas.

### Revisión del 30 de diciembre de 2026

Tras corregir los puntos de la revisión del código y del parecido con el diseño se repitieron estas comprobaciones. Se usaron un iPhone Duo simulado (iOS 27) y un teléfono Android virtual (API 35), con el servicio real, repositorios desechables y un proxy local en lugar de Tailscale.

| Caso | Lo observado |
| --- | --- |
| Reinicio del servicio con texto sin guardar | Se escribió en el editor y se reinició el servicio sin carpetas abiertas. La app mostró «Esta carpeta no está abierta en el Mac». Al abrirla de nuevo volvió al editor con el texto y se guardó. El diff en el Mac contenía solo ese cambio. |
| Petición de permiso | Un programa de prueba ejecutó el hook real. La tarjeta permitió con un toque una orden que se veía entera y el hook recibió `allow`. Una orden larga, sin el aislamiento de Claude Code, obligó a abrir «Ver completa». |
| Commit y conflicto | El commit incluyó los tres archivos revisados. Un conflicto resuelto desde el teléfono dejó en el índice el resultado elegido. |
| Hojas | Se cerraron arrastrando. Con un mensaje escrito, la hoja volvió a su sitio. En Android se abrió la paleta con el teclado y se cerró solo el teclado con Atrás. |
| Texto muy grande | En los dos sistemas los títulos, los nombres de proyecto, los contadores y el aviso de merge ocupan líneas propias en vez de cortarse. |
| Privacidad y pantalla dividida en Android | La vista de recientes y el panel de avisos mostraron la app cubierta. En pantalla dividida siguió visible con el foco en la otra app. |
| Menú lateral del iPhone Duo | Los iconos y los nombres quedaron en el eje del reloj con el dispositivo cerrado y abierto, en claro y en oscuro, sin tocar el borde de la opción elegida. |
| Volver tras salir con Atrás en Android | La app se quedaba sin conexión porque la actividad nueva ya estaba activa al empezar a escuchar. Corregido, reconectó en cuatro de cuatro intentos. |

No se repitieron en hardware físico ni con Tailscale. Tampoco se probaron VoiceOver, TalkBack, el dictado ni una sesión real de Claude Code con estos cambios. El trabajo `mobile` de CI no se ha ejecutado todavía en GitHub.

## Pruebas automáticas

| Comprobación | Resultado |
| --- | --- |
| Escritorio y servicio móvil | 2.356 pruebas en 223 archivos con `npm test`. |
| Cliente móvil | 298 pruebas con `npm test`, incluidos los reintentos de cámara y el tamaño del visor en M02. Se comprobó TypeScript con `npm run typecheck`. |
| Terminal y editor locales | Las pruebas de ambas vistas pasaron con `npm run test:views`. |
| Transporte en Swift | Siete pruebas de direcciones, huellas y lectura de respuestas. |
| Transporte en Kotlin | Seis pruebas con `:adar-transport:testDebugUnitTest`. |
| Demo de escritorio | `npm --prefix mobile run test:demo` comprobó la apertura de un único proyecto desechable, sin dispositivos vinculados y con el servicio apagado. Se verificaron el remoto local, un merge, un commit pendiente de push y un cambio sin preparar. |

## Mediciones locales

Las mediciones corresponden a ejecuciones de prueba con JavaScript empaquetado. El Mac M4 ejecutaba tanto el servidor como el dispositivo virtual. Los valores incluyen la carga de esa máquina y el coste de capturar la pantalla.

| Prueba | Resultado observado |
| --- | --- |
| Terminal de iPhone 17 | En dos series de diez toques sobre el teclado del sistema, el tiempo entre la tecla visible y su eco en la terminal tuvo medianas de 82 y 84 ms. Se vieron las veinte pulsaciones. La primera de cada serie tardó 483 y 395 ms respectivamente. |
| Terminal de Android | Tras detectar una línea incompleta bajo carga se añadieron controles de secuencia. Se comparó lo recibido por el Mac con un comando sintético, una ráfaga de cinco líneas y otra entrada mediante toques en Gboard. Coincidieron 15, 75 y 15 caracteres respectivamente, incluidos los retornos. |
| Primer dibujo del grafo | En el emulador ARM64 de teléfono, con GPU del anfitrión, el primer muestreo con carriles terminó a los 1,96 s del toque. El Mac tardó 87 ms en leer el estado y 506 ms en leer la primera página del repositorio de 101.081 commits. Una ejecución anterior con el anfitrión bajo mayor carga llegó a 7,92 s. |
| Desplazamiento del grafo | Se hicieron diez deslizamientos y otros doce hasta pasar de página. En ambos tramos, `dumpsys gfxinfo` midió 20 ms de mediana y 24 ms en el percentil 95. Android clasificó 3 de 384 y 7 de 442 fotogramas como tardíos. La memoria PSS pasó de 176 a 196 MiB entre el comienzo y el final. |

Queda por medir el recorrido en redes y equipos independientes. La comprobación de secuencia empieza donde la vista recibe el evento. Por sí sola no detecta una tecla que el sistema no llegue a entregar al campo de entrada.

## Antes de distribuir

- Medir apertura, latencia, recuperación y consumo entre dos nodos al pasar de Wi-Fi a datos móviles, al suspender el móvil y al reactivar el Mac. Probar con y sin alimentación y con la pantalla del Mac bloqueada.
- Ampliar la prueba de cámara a Android y a otros modelos de iPhone y iPad. Probar biometría, teclado físico, puntero, dictado, composición de texto, VoiceOver y TalkBack en hardware real. Repetir el plegado y la multitarea. Los mínimos de compilación son iOS/iPadOS 16.4 y Android API 24.
- Usar únicamente cuentas y proyectos de prueba autorizados para validar con cada proveedor las credenciales, reglas protegidas, permisos de publicación, revisiones y fusiones.
- Preparar las firmas de distribución y comprobar instalación y actualización de las versiones firmadas. Los artefactos locales de pruebas no se han enviado a las tiendas.

Los procedimientos y comandos para repetir estas pruebas se encuentran en la [guía de desarrollo](DESARROLLO.md#recorridos-de-prueba).
