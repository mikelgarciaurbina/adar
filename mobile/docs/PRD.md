# Adar Mobile

Documento de requisitos de producto para diseño · iOS, iPadOS y Android · Versión 1.1

> **Para desarrollo.** La [v4](../design/index.html) es la referencia visual. Las [decisiones vigentes](DECISIONES.md) y la [especificación](../design/especificacion.html) concretan las propuestas de este PRD. La [arquitectura acordada](ARQUITECTURA.md) usa React Native, Expo y TypeScript, con HTTPS y WSS sobre Tailscale. Los recorridos de la sección 19 sirven como casos de aceptación. Consulta el [informe de verificación](VERIFICACION.md) para distinguir las pruebas realizadas en la aplicación de la revisión de las maquetas estáticas. La app está en inglés, como Desktop. Los textos entre comillas de este documento son los de las maquetas.

**Continuar en el móvil el trabajo que se está ejecutando en el Mac.** Abrir la misma terminal, seguir una rama en el grafo, revisar qué ha cambiado y decidir el siguiente paso sin perder la sesión.

## 01. Qué vamos a diseñar

Imagina que dejas dos agentes trabajando y sales de casa. En el tren abres Adar, encuentras una pregunta pendiente y miras el cambio antes de contestar. Corriges una línea, preparas solo ese bloque y haces un commit. Al llegar, el commit ya está en el grafo del Mac y el otro agente sigue trabajando.

### El encargo

Diseñar una aplicación completa para **teléfonos, plegables y tabletas**, con macOS como primer equipo anfitrión. El encargo incluye iPhone, iPhone Duo, iPad y los tres formatos en Android. Todos deben ofrecer las mismas funciones según los permisos concedidos. La referencia funcional es Adar Desktop 0.42.1.

Una persona debe poder trabajar también sin agentes. Abrir una terminal, explorar el historial o editar un archivo son puntos de entrada de primer nivel. En este documento, «móvil» engloba los tres formatos.

| Prioridad de diseño | Resultado esperado |
| --- | --- |
| A · Prototipar primero | Vincular, reconectar, cambiar de proyecto, responder a un agente, operar una terminal, navegar el grafo, editar, preparar líneas, hacer commit y push, revisar una PR. |
| B · Completar la cobertura | Diseñar también los flujos avanzados de cada sección, desde worktrees y rebase hasta la recuperación de commits. Entregar sus pantallas, transiciones y excepciones. |
| En el Mac | Autorizar el dispositivo, ampliar sus permisos, confiar en repositorios nuevos, configurar credenciales y resolver solicitudes del sistema. La app indica qué falta y dónde continuar. |
| Fuera de esta versión | Servidores y cuentas de Adar, notificaciones push, un servicio independiente que siga tras salir de Adar, despertar el equipo por internet, escritorio remoto y ejecución local de Git en el dispositivo móvil. |

Las letras A y B indican el orden de trabajo de diseño. Ambas forman parte del encargo. Los flujos de conexión y permisos M01 a M06 son comunes a toda la aplicación y se diseñan primero.

> **Criterio de éxito.** La persona sabe en qué equipo, proyecto y rama va a actuar, puede comprobar el resultado y puede volver a la tarea que tenía abierta.

## 02. Navegación y contexto

Tras verificar el estado del equipo autorizado, abrir Agentes si hay una respuesta pendiente. En los demás casos, recuperar la última vista permitida o abrir Proyectos en el primer acceso. Validar esta prioridad con usuarios.

### Dos niveles de navegación

| Ámbito | Destinos y contenido |
| --- | --- |
| Equipo | **Agentes**, **Proyectos** y **Revisiones**. El nombre del Mac abre Conexión, dispositivos y ajustes. Mostrar siempre el estado de conexión. |
| Proyecto | **Terminal**, **Grafo**, **Cambios** y **Archivos**. Recordar la última sección por proyecto. El selector de rama abre referencias y worktrees. |
| Detalle | Agente, sesión, commit, archivo, diff o revisión. Mostrar el detalle a pantalla completa o junto a su origen según el espacio disponible. Una hoja breve permite elegir, filtrar o confirmar. En un teléfono, la paleta, el lanzador, la sincronización, el merge de una revisión, los cambios del turno y la conexión se abren como hoja sobre la pantalla de origen, que se conserva debajo. |
| Acciones globales | Buscar y ejecutar acciones desde una paleta accesible sin teclado físico. Buscar proyectos, sesiones, archivos, ramas y commits. Mostrar el destino antes de ejecutar. |

### Distribuciones adaptativas obligatorias

Elegir la distribución según el espacio útil de la ventana, teniendo en cuenta el teclado, el tamaño del texto y las zonas reservadas del dispositivo. Una tableta en pantalla dividida puede necesitar la vista compacta. Compartir los componentes de Basoa y conservar las mismas acciones al cambiar de distribución.

| Vista | Compacta · Un panel | Intermedia · Dos paneles | Expandida · Hasta tres paneles |
| --- | --- | --- | --- |
| Navegación | Barra inferior y una vista a la vez. | Lista y detalle con separador ajustable. | Barra lateral plegable, área de trabajo y detalle redimensionable. |
| Agentes | Lista o sesión elegida. | Lista y terminal, o terminal y cambios del turno. | Lista, terminal y cambios del turno. |
| Terminal | Sesión activa y selector. | Dos sesiones o terminal y archivo. | Varios paneles ajustables con foco visible. |
| Grafo | Grafo a pantalla completa. El detalle se abre al tocar un commit. | Grafo y detalle del commit seleccionado. | Ramas, grafo y detalle del commit. |
| Archivos | Árbol o editor. | Árbol y editor. | Árbol, editor y cambios. |
| Diffs y revisiones | Diff unificado y acceso a los archivos. | Comparación en paralelo si las líneas siguen siendo legibles. | Explorador junto al diff en paralelo, con acceso a los hilos. |

### Continuidad al plegar o redimensionar

- **iPhone Duo y plegables Android.** Diseñar la pantalla exterior compacta, la interior desplegada y la transición en ambos sentidos. Con el dispositivo parcialmente plegado, mantener el cursor, los controles y las confirmaciones fuera de la zona del pliegue.
- **iPad y tabletas Android.** Probar pantalla completa y multitarea con ventanas redimensionables. Permitir ajustar u ocultar paneles y recuperar su tamaño al volver a disponer de espacio. Todas las tareas deben poder completarse por tacto y con teclado físico, ratón o trackpad.
- **Al reducir espacio**, conservar en primer plano el panel donde se estaba trabajando. Mantener el proyecto, la sesión, el commit seleccionado, la posición de lectura, el cursor y los borradores. Atrás recupera la lista o vista de origen.
- **Al ampliar espacio**, recuperar los paneles relacionados sin cambiar la selección ni iniciar otra sesión. El cambio de tamaño nunca envía texto, acepta permisos ni repite una operación. Si la app pierde el foco, aplicar las reglas de control de T01.

### Cómo moverse sin perder el hilo

- En la vista compacta, sustituir la navegación global por la del proyecto al entrar en él. Mantener una vía clara de vuelta. Evitar dos barras inferiores simultáneas.
- Mostrar proyecto y rama o carpeta. Si dos worktrees comparten nombre, añadir la ruta relativa o el alias. El selector permite cambiar de proyecto sin volver al inicio.
- Desde un agente, abrir su diff, saltar al archivo y volver a la misma línea del diff. Otro paso atrás recupera el agente, su posición y el texto aún sin enviar.
- Guardar por vista la selección, los filtros y el desplazamiento durante la sesión. La navegación de la app móvil es independiente de la ventana del Mac. Las operaciones sobre el trabajo son compartidas.
- En modo concentración, ocultar barras con una acción visible para recuperarlas. Mantener visibles el destino de escritura y cualquier pérdida de conexión.

> **Prueba.** Desde un proyecto, llegar al grafo, a la terminal, a los cambios o al árbol en un toque con la navegación visible. Abrir una revisión desde un commit y regresar sin perderlo.

## 03. Activación y vínculo

El móvil y el Mac deben tener Tailscale conectado y poder comunicarse en la misma red privada. Adar solo acepta conexiones remotas por esa vía. Si se desconecta Tailscale, deshabilitar el acceso en lugar de exponerlo por la red local o por internet.

### M01 · Ajustes del Mac

En **Settings → Mobile**, mostrar el acceso remoto desactivado inicialmente. Al activarlo, comprobar la conexión privada, ofrecer instrucciones de instalación o reintento y habilitar **Vincular dispositivo** cuando esté disponible.

Mostrar la IP privada de Tailscale en la que escuchará Adar. El Mac crea un certificado local. La app móvil comprueba su huella al vincular y al conectar. Esta versión prescinde de Tailscale Serve, MagicDNS, dominios y certificados públicos.

> **Texto propuesto.** «Deja Adar abierto y el Mac despierto. Puedes cerrar la ventana y bloquear la pantalla. Si sales con ⌘Q, se desconectará el móvil».

Ofrecer «Evitar el reposo por inactividad» y «Solo con corriente», con estado efectivo y aviso al desenchufar. Permitir apagar la pantalla. Explicar que cerrar la tapa o elegir Reposo puede interrumpir el acceso. [Reposo del Mac](https://support.apple.com/es-es/guide/mac-help/mh10330/mac).

### M02 · Vincular desde la app móvil

1. **Preparar.** Presentar requisitos y acciones «Comprobar conexión» y «Cómo configurar Tailscale». Ningún registro en Adar ni dirección IP que memorizar.
2. **Escanear.** El Mac muestra un QR temporal de un solo uso, su caducidad y Cancelar. Pedir cámara al tocar «Escanear QR». Si se deniega, ofrecer Ajustes. Como alternativa, copiar la IP y los seis grupos de cuatro caracteres de la huella, comprobar la conexión e introducir el código temporal de ocho cifras. Ningún código se acepta por segunda vez.
3. **Verificar.** Mostrar el nombre del móvil, la IP del Mac y un código de comparación de seis cifras. Confirmar la coincidencia en el Mac. El Mac permite elegir proyectos y permisos, aceptar o rechazar. Mientras tanto el móvil espera sin mostrar información del equipo.
4. **Entrar.** Confirmar equipo y permisos concedidos, cargar datos actuales y abrir el destino inicial. Si se rechaza, caduca o se reutiliza el código, explicar cómo generar otro.

### M03 · Gestionar el vínculo

En el Mac, listar nombre, acceso, última conexión y Revocar. Cada dispositivo tiene una credencial propia que permite volver a conectarse sin escanear otro QR mientras el vínculo sea válido. Revocar un dispositivo invalida su credencial. Desactivar el acceso corta todas las conexiones. En el móvil, distinguir Desconectar de Olvidar equipo. Cambiar de equipo exige una selección explícita. Solo uno está activo a la vez.

## 04. Permisos y control

El Mac decide qué puede consultar o cambiar cada dispositivo vinculado. La pertenencia a la red privada permite llegar al equipo. La vinculación y los permisos de Adar autorizan cada acción. La política inicial de Tailscale puede permitir comunicación entre todos los dispositivos. [Acceso entre dispositivos](https://tailscale.com/docs/concepts/device-visibility).

### M04 · Autorización en el Mac

En el Mac, empezar sin proyectos marcados y ofrecer tres vistas que conservan la misma selección.

- **All projects** permite seleccionar todos los proyectos disponibles con una casilla y conceder **Read**, **Edit** y **Run & publish** con tres casillas más.
- **By group** repite los controles por grupo y permite elegir los proyectos sin grupo.
- **Custom** muestra las carpetas y sus ocho permisos independientes. Las terminales de grupo solo admiten cuatro.

Seleccionar un proyecto le da inicialmente «Estado e historial». Mostrar la selección parcial y pedir una sola confirmación de riesgo al activar la ejecución en bloque. Permitir revisar las rutas y los permisos antes de aceptar. Conservar los permisos existentes al editar un vínculo y excluir los proyectos que se abran después. Consultar los [controles rápidos](DECISIONES.md#quién-autoriza-cada-acción) y la [matriz de la v4](../design/especificacion.html#permisos).

| Permiso propuesto | Qué explicar antes de concederlo |
| --- | --- |
| Consultar proyectos | Elegir expresamente las carpetas compartidas. Ver estado, historial y actividad. Mostrar por separado el acceso a contenido de archivos, diffs y salida de terminal, que pueden incluir secretos. |
| Editar archivos | Crear, modificar y guardar en los proyectos permitidos. Avisar de que el código modificado puede ejecutarse después en el Mac. |
| Operar Git y revisar | Distinguir cambios locales de publicar, comentar, fusionar o modificar remotos con la identidad del Mac. Mostrar la cuenta y el destino. |
| Dirigir agentes | Enviar instrucciones o resolver solicitudes compatibles. El agente puede usar herramientas y cambiar el equipo según sus propios permisos. |
| Controlar terminales | Permiso de alto riesgo, desactivado inicialmente. Abrir o escribir en una shell puede dar acceso a todo lo que alcanza el usuario del Mac, incluso fuera del proyecto. |

### Qué ocurre al cambiar los permisos

- Mostrar el alcance concedido en el móvil. Una acción bloqueada explica el permiso que falta y cómo activarlo en el Mac. Ningún control del móvil amplía ese alcance.
- Si se revoca un permiso, interrumpir ese acceso, retirar el contenido afectado y volver a una vista autorizada. Revocar el dispositivo invalida la sesión y exige volver a vincular.
- Ocultar contenido sensible en la vista de aplicaciones recientes. Ofrecer bloqueo local mediante el sistema. Evitar copiar automáticamente texto, secretos o rutas al portapapeles.

> **Control de acceso.** El Mac debe autorizar por separado el control de una terminal y la edición de archivos para cada dispositivo y carpeta. La escritura en una terminal requiere además el control exclusivo de la sesión. El puente web de desarrollo queda fuera del acceso móvil.

## 05. Conexión y avisos

Al abrir la app o recuperar la red, verificar el vínculo y los permisos antes de actualizar sesiones, solicitudes, repositorio y operaciones. Habilitar la entrada solo después de comprobar el destino y recuperar el control cuando sea necesario. Nunca guardar pulsaciones, órdenes ni aprobaciones para ejecutarlas al reconectar.

Consultar el resultado de cada operación por su identificador original. Si sigue en curso, recuperar el progreso. Si terminó, mostrar el resultado. Si se desconoce, mantener «Sin confirmar» en todas las vistas hasta comprobarlo. Ofrecer repetir únicamente la parte que se sabe que no llegó a ejecutarse o publicarse.

### M05 · Estados que deben tener pantalla o variante

| Estado | Respuesta de la interfaz |
| --- | --- |
| Conectando | Nombre del equipo, progreso, Cancelar y, si tarda, diagnóstico. Mantener el destino pendiente de abrir. |
| En línea | Estado discreto. Al tocarlo, mostrar equipo, acceso concedido, energía si se conoce y última sincronización. |
| Conexión perdida | Bloquear escritura al instante. Mostrar la última lectura marcada como antigua mientras siga autorizada en memoria. «Reconectar» recupera la conexión sin repetir operaciones. |
| Mac inaccesible | «No podemos contactar con tu Mac». Guiar para comprobar Tailscale, red, reposo y Adar abierto. Indicar una causa concreta solo si se conoce. |
| Resultado sin confirmar | «No sabemos si se completó el push». Comprobar el resultado en el Mac antes de ofrecer otra acción. Evitar reenvíos automáticos. |
| Acceso revocado o versión incompatible | Retirar los datos al revocar. Ofrecer vincular de nuevo o actualizar el dispositivo indicado según el caso. |

### M06 · Actividad sin servidores de Adar

Con la app visible y conectada, los eventos del Mac actualizan filas y contadores. Mostrar un aviso breve al necesitar respuesta, terminar un turno o cambiar una revisión seguida. Tocar el aviso abre el objeto exacto. Agrupar repeticiones y evitar interrumpir si ya se está viendo. Permitir silenciar por proyecto.

Al volver, mostrar «Desde tu última visita» con pendientes vigentes y novedades verificables. No reproducir una ráfaga de avisos antiguos ni dar por leída una pregunta al recibirla.

> **Decisión.** Aplazar las notificaciones push y locales del sistema. El dispositivo podría no recibir el evento mientras la app está suspendida. No pedir permiso de notificaciones ni prometer avisos con la pantalla bloqueada. [Segundo plano en iOS](https://developer.apple.com/documentation/uikit/about-the-background-execution-sequence) y [reposo en Android](https://developer.android.com/training/monitoring-device-state/doze-standby).

## 06. Proyectos y grupos

La lista debe permitir encontrar el proyecto correcto aunque haya varios repositorios con el mismo nombre, distintas ramas en carpetas separadas o terminales que pertenezcan a un grupo.

### P01 · Selector de proyectos · A

- Agrupar abiertos y recientes autorizados. Buscar por nombre, grupo o ruta permitida. Plegar grupos y conservar su icono y color. Una fila muestra rama, cambios, commits por subir o traer y agentes pendientes cuando proceda.
- Separar en la fila la apertura del proyecto de su menú de acciones. Distinguir el proyecto activo en la app móvil del que está visible en el Mac.
- En una carpeta sin Git, mostrar ruta, Terminal y Archivos. Ofrecer iniciar un repositorio si hay permiso. En un repositorio aún sin commits, guiar al primer commit.
- Si el Mac no comparte ningún proyecto, explicar cómo elegirlos allí. Distinguir ese estado de una búsqueda vacía, una carpeta borrada o un equipo desconectado.

### P02 · Gestionar desde el móvil · B

| Tarea | Decisiones que debe mostrar el diseño |
| --- | --- |
| Abrir, clonar o iniciar | Elegir una ubicación permitida del Mac, remoto sin credenciales visibles y rama inicial si corresponde. Mostrar progreso, error y resolución en el Mac si requiere confianza. |
| Organizar | Crear, renombrar, ordenar y plegar grupos, cambiar color e icono, mover proyectos y agrupar repositorios de una carpeta. Indicar si se modifica la organización del escritorio. |
| Trabajar en grupo | Abrir terminales del grupo, saltar a un repositorio y hacer fetch de todos con resultados por proyecto. Conservar los que tuvieron éxito si otro falla. |
| Cerrar o reabrir | Diferenciar salir de una vista móvil de cerrar el proyecto en el Mac. Enumerar procesos, recordatorios y ediciones afectados antes de cerrar. Recuperar el último proyecto cerrado cuando sea posible. |

> **Prueba.** Dos carpetas se llaman «api». El usuario puede elegir la del grupo correcto, identificar su rama y volver atrás sin cerrar ninguna sesión del Mac.

## 07. Agentes y turnos

La pregunta principal al abrir esta vista es «¿Quién me necesita y para qué?». Un turno comprende la actividad desde la última instrucción. Dos agentes pueden trabajar en la misma carpeta.

### A01 · Todos los agentes · A

Ordenar por «Necesita respuesta», «Trabajando», «Ha terminado» e «Inactivo». Dentro de cada grupo, primero el cambio más reciente. Si el agente no informa de su estado, indicar «Estado desconocido». Una fila incluye agente, tarea si se conoce, proyecto, rama o carpeta, tiempo en ese estado y cambios observados. Ofrecer «Siguiente pendiente».

### A02 · Responder sin equivocarse de sesión · A

1. Abrir la sesión seleccionada y mantenerla fija aunque cambie el orden de la lista. Ver su terminal, la actividad del turno y cualquier petición disponible.
2. Distinguir una pregunta de una autorización. Para una pregunta, escribir, revisar el destino y pulsar Enviar. Para un permiso verificable, leer la acción real, sus argumentos y el directorio, con opciones «Permitir una vez» y «Rechazar».
3. Enviar una sola decisión vinculada a esa solicitud. Si caduca, cambia o ya se respondió en el Mac, retirar los botones y mostrar el estado actualizado.
4. Si solo existe una señal de espera, mostrar «Abrir terminal» con el permiso adecuado o «Continuar en el Mac». Nunca convertir una señal o texto impreso en una aprobación automática.

### A03 · Continuar el trabajo · B

Lanzar Claude Code, Codex, Gemini CLI, Grok u otro lanzador disponible en el Mac. Presentar cambios, commits, rama, push y worktree observados durante el turno. Usar «Cambios durante este turno», sin atribuirlos a un agente por coincidencia temporal. Mostrar recordatorios activos, su próxima ejecución y el efecto de cerrar la sesión.

> **Caso crítico.** Dos sesiones de Codex comparten proyecto. Mientras se escribe una pregunta sobre la línea 42, otra sesión pasa a necesitar respuesta. El texto y el foco permanecen en la primera.

## 08. Terminal interactiva

La persona debe poder retomar la sesión que dejó abierta, con su proceso real y su salida reciente. Una terminal puede contener un agente, una shell, un editor de consola o un programa que sigue imprimiendo resultados.

### T01 · Sesiones y control · A

Mostrar sesiones por proyecto o grupo con nombre, ubicación, proceso, actividad y estado de acceso. Distinguir «Volver a la lista» y «Cerrar terminal en el Mac». Antes de cerrar, mostrar el proceso y los recordatorios que terminarían.

Con permiso, un toque en la terminal basta para escribir en ella. Salir de la app móvil deja el proceso vivo en el Mac. Solo un teclado escribe a la vez y la interacción local en el Mac tiene prioridad. Al empezar a escribir allí, o al perder conexión o foco de la app, dejar de enviar teclas y seguir con otro toque.

### T02 · Leer y escribir · A

| Situación | Comportamiento esperado |
| --- | --- |
| Teclado abierto | Cursor y última línea visibles. Esc, Tab, Ctrl, Alt, flechas y combinaciones como Ctrl+C para interrumpir se despliegan sobre la barra con un botón. Indicador de modificador activo y forma de cancelarlo. |
| Entrada directa | Teclas al programa enfocado, sin autocorrección. El mensaje a un agente se escribe en su propia terminal. Allí el Intro del teclado añade una línea y un botón en pantalla envía. En una shell, Intro ejecuta. Probar acentos y teclado físico. |
| Pegar y copiar | Selección táctil y copia explícita. En una shell, previsualizar pegados de varias líneas o con saltos finales y advertir si pueden ejecutar comandos. En el mensaje de un agente entran sin preguntar. Rechazar los caracteres de control. |
| Salida continua | Leer hacia atrás sin saltos, también en un programa a pantalla completa que guarda su propio historial. Botón «Ir al final» y marca de nueva salida. Señalar si falta historial. Reconectar sin duplicar texto ni bloquear el proceso del Mac. |

### T03 · Espacio y herramientas · B

Buscar, saltar entre comandos, limpiar la vista, crear sesiones y cambiar de panel. Aplicar las distribuciones de la sección 02 en ambas orientaciones. Con varias sesiones visibles, marcar cuál recibe las teclas y permitir ampliarla a pantalla completa. Mantener el tamaño de la terminal del Mac al observar. Para programas de ancho fijo, permitir desplazamiento horizontal y ajuste de fuente antes de redimensionar la sesión compartida.

## 09. Grafo de Git

El grafo debe permitir seguir la historia de una rama, reconocer dónde se unió con otra y comparar dos puntos. La topología tiene que poder leerse en un teléfono vertical, incluso si hay muchos carriles.

### G01 · Historial · A

- Dibujar carriles continuos y conexiones entre padres e hijos. Usar anillo para commit, nodo lleno con halo para HEAD, punto para merge, círculo discontinuo para cambios sin commit y caja para stash. Añadir etiquetas para rama actual, remotas, tags y worktrees.
- Conservar en cada fila el nodo y el asunto. Priorizar la referencia actual y agrupar las demás bajo «+3» con acceso a la lista. Autor, fecha y SHA se amplían en el detalle. Distinguir selección de HEAD.
- Si faltan columnas, acotar el ancho de carriles, indicar el recorte y mantener visible el nodo seleccionado. Ofrecer ampliar el grafo y volver a HEAD. Mantener fijo el commit de lectura al cargar más historial o recibir commits nuevos.
- Buscar por mensaje, autor, SHA, rama, tag, archivo o código cambiado. Filtrar, ocultar o aislar ramas. Indicar filtros activos y ofrecer «Mostrar todo». Resaltar novedades desde la última visita.

### G02 · Del nodo al cambio · A

Tocar una fila abre mensaje completo, autoría, padres navegables, referencias, SHA copiable y lista de archivos con sus diffs. Tocar una referencia abre sus acciones. La fila sin commit lleva a Cambios. Volver conserva fila, escala y filtros.

### G03 · Comparar y actuar · B

Elegir un origen y «Comparar con…», seleccionar destino y leer la dirección antes de ver archivos. Permitir invertir el rango. Seleccionar varios commits para cherry-pick. Sustituir arrastrar ramas por una acción explícita con origen y destino, accesible también sin gestos.

> **Prueba visual.** Presentar un merge con dos padres, ocho carriles, cinco referencias en un nodo y HEAD separado de la selección. La persona puede seguir ambos padres y explicar qué rama tiene activa.

## 10. Ramas, worktrees y remotos

El selector de rama reúne las referencias del repositorio. Debe ser posible localizar una rama por nombre, saber si está en uso y ver qué cambiaría antes de actuar.

### R01 · Rama actual · A

Identificar la rama activa, su upstream y los commits de diferencia en ambos sentidos. Buscar en locales y remotas por carpetas. Crear a partir de una referencia o cambiar de rama. Si hay cambios incompatibles, ofrecer revisarlos o guardarlos en un stash. Si la rama ya está abierta en otro worktree, ofrecer ir allí.

### R02 · Operaciones del repositorio · B

| Elemento | Funciones y estados necesarios |
| --- | --- |
| Ramas | Renombrar, mover, cambiar upstream, traer una remota, avanzar sin merge, fusionar, hacer rebase y borrar local o remota. Mostrar commits propios que se perderían. |
| Limpieza | Agrupar candidatas por motivo. Excluir base, protegidas y reglas «Nunca limpiar». No preseleccionar entornos. Diferenciar selección local y remota y mostrar fallos parciales. |
| Worktrees | Crear una carpeta de trabajo desde rama, commit o PR, abrir, bloquear, desbloquear, retirar, limpiar registros huérfanos y finalizar tras el merge. Advertir sobre cambios y commits sin otra referencia. |
| Tags | Crear ligeros o anotados, localizar el commit, publicar y borrar. Diferenciar el tag local de cada copia remota. |
| Stashes | Guardar todo, archivos elegidos o solo lo preparado, con mensaje opcional. Ver diff, aplicar, aplicar y retirar, restaurar índice o eliminar. Identificar la entrada aunque cambie su posición. |
| Remotos y submódulos | Añadir, renombrar, editar URL y eliminar un remoto. Mostrar destino sin secretos. Inicializar y actualizar submódulos con opción recursiva. Señalar qué carpeta falló. |

> **Confirmación.** «Fusionar feature/pagos en main» debe mostrar el origen y el destino completos. Si la referencia se movió durante la lectura, detener la acción y actualizar la comparación.

## 11. Cambios y diffs

Un mismo lector sirve para los cambios locales, un commit, una comparación, el turno de un agente y una revisión. Su cabecera identifica qué dos versiones se comparan. Las acciones dependen del origen.

### D01 · Qué entra en el commit · A

Mostrar rama y resumen por estado. Alternar entre una lista con controles de preparación y dos listas, «Cambios» y «Preparados». Incluir nuevos, modificados, eliminados, renombrados y conflictos. Identificar archivos parcialmente preparados en ambos lados. Filtrar por ruta.

1. Abrir un archivo. Mostrar diff unificado, ruta, números de línea, signos de adición y eliminación, contexto expandible y cambios dentro de la línea.
2. Tocar el margen para seleccionar una línea. Ampliar el rango por extremos o con botones. Ofrecer selección por bloque y archivo. Distinguir selección temporal de contenido ya preparado.
3. Mostrar «Preparar 3 líneas» o «Quitar 3 líneas de preparados» y actualizar contadores y diff tras confirmar el Mac. Si cambia el archivo, deshacer la selección obsoleta y pedir revisarla.
4. Permitir avanzar al siguiente archivo sin regresar al listado. Conservar ubicación al abrir el editor, historial, blame o una pregunta al agente.

### D02 · Lectura avanzada · B

- Ofrecer vista paralela cuando haya ancho, código completo, ajuste de líneas y navegación entre bloques. Para imágenes, alternar versiones, superponer, deslizar y resaltar diferencias con zoom.
- Separar Descartar de Quitar de preparados. Mostrar qué contenido se perderá. Para Ignorar, previsualizar la regla y su alcance antes de modificar el archivo de exclusiones.
- Diseñar binario, archivo grande, contenido truncado, solo cambio de permisos, sin diferencias y error de lectura. Una vista incompleta no debe parecer una revisión completa.

> **Prueba.** De dos bloques en el mismo archivo, preparar tres líneas del primero. El segundo y los cambios de otro archivo deben quedar fuera del resumen del commit.

## 12. Commit, pull y push

Antes de confirmar, debe quedar claro qué se guarda en el Mac, qué se publica y con qué identidad. Presentar los siguientes pasos según el estado actual del repositorio.

### C01 · Crear un commit · A

- Mostrar rama, autor, archivos incluidos y diff de lo preparado. Conservar el resumen y la descripción mientras se revisa. Si falta identidad, guiar para configurarla con el alcance adecuado.
- Ofrecer «Commit», «Preparar todo y hacer commit» y «Commit y push». Desde un turno, incluir solo sus archivos seleccionados y mostrar los preparados que quedan fuera. Si hay preparación parcial o un merge, dirigir a Cambios.
- Mostrar progreso durante los hooks. Ofrecer detener el commit únicamente si el Mac lo admite. Distinguir cancelación solicitada de cancelación confirmada.
- Al terminar, mostrar el nuevo SHA y «Ver en el grafo». Conservar el commit aunque se corte la conexión durante el push. Mientras se desconozca el resultado, mostrar «Guardado en el Mac · Push sin confirmar». Ofrecer publicar el commit existente solo cuando el Mac compruebe que no llegó.

### C02 · Sincronización · A

| Estado | Acción y contexto |
| --- | --- |
| Cambios remotos desconocidos | Fetch, elegir remoto y ofrecer limpieza de referencias obsoletas. Mostrar última actualización y fallos de acceso. |
| Rama por delante | Push con destino explícito. Si falta upstream, elegir remoto y rama. Avisar si el nombre apunta inesperadamente a una rama principal. |
| Rama por detrás o divergente | Revisar commits entrantes y salientes. Elegir pull con avance directo, merge o rebase según proceda. Una historia reescrita requiere revisión aparte. |
| Requiere credenciales | «Completa el acceso en Adar en tu Mac». Mantener el contexto y comprobar el resultado al volver. No pedir tokens ni contraseñas en la app móvil. |

### C03 · Cambiar historial publicado · B

Permitir amend y edición del mensaje de un commit anterior con vista del alcance. Para un push forzado, usar solo la variante con lease, mostrar los commits remotos afectados y pedir confirmación. Si el remoto cambió, volver a comparar.

## 13. Conflictos y recuperación

Una operación iniciada en cualquiera de los dos dispositivos debe poder seguirse desde el móvil. Dar prioridad a los conflictos sobre la acción habitual de sincronización.

### H01 · Resolver un conflicto · A

1. Mostrar una banda persistente con operación, ramas, progreso y archivos pendientes. Tocar para volver al punto pendiente, incluso tras reconectar.
2. Abrir una región con tres vistas enlazadas, cada versión identificada por su origen real y el resultado editable. En un rebase, evitar etiquetas ambiguas como «mío» y «suyo».
3. Elegir un lado, combinar ambos o editar el resultado. Mostrar la siguiente región sin resolver. Permitir revisar el archivo completo y recuperar la versión anterior antes de guardar.
4. Guardar y marcar como resuelto después de validar la versión. Continuar cuando proceda. Ofrecer Saltar solo si es válido y explicar qué se omite. Abortar muestra su efecto y pide confirmación.

### H02 · Historial avanzado · B

| Flujo | Interacción esperada |
| --- | --- |
| Merge y rebase | Elegir avance directo, commit de merge o squash cuando se permita. Para rebase, identificar la base y los commits que cambiarán. |
| Rebase interactivo | Reordenar por arrastre o botones, elegir pick, reword, edit, squash, fixup o drop. Validar la secuencia, advertir si se aplanan merges y revisar antes de aplicar. |
| Cherry-pick, revert y reset | Presentar orden, padre principal en merges y opción sin commit si procede. Explicar qué conservan soft, mixed y hard en el índice y la carpeta de trabajo. |
| Deshacer y rehacer | Mostrar la operación disponible y comprobar que la referencia sigue donde se esperaba. Si se movió, abrir el grafo. Evitar ofrecer deshacer cuando no sea seguro. |
| Reflog y rescate | Alternar commits perdidos y movimientos por referencia. Agrupar por causa, inspeccionar diff, buscar en profundidad, restaurar rama o crear una de recuperación. |

> **Prueba.** Abrir un rebase en conflicto, resolver el primer archivo en el móvil y el segundo en el Mac. La vista actualizada habilita Continuar sin repetir ninguna resolución.

## 14. Archivos y editor

Los archivos viven en el Mac. Cada vista debe identificar proyecto, ruta y versión. Desde un enlace como `src/payments.ts:42` se debe llegar a la línea correcta y regresar a la terminal o al diff de origen.

### F01 · Explorar y guardar · A

- Árbol con migas de navegación, exploración por carpeta y búsqueda por nombre. Mostrar cambios Git junto a cada archivo. Abrir texto o imagen, crear archivos y carpetas y alternar entre documentos abiertos.
- Editor con sintaxis, números de línea, búsqueda, reemplazo con confirmación, deshacer y rehacer. Indicador de modificaciones sin guardar y botón Guardar accesible con el teclado abierto.
- Si el archivo cambia en el Mac sin ediciones locales, actualizar conservando posición. Si hay ediciones, mostrar «El archivo cambió en el Mac» y comparar ambas versiones. Permitir incorporar cambios o guardar una copia autorizada. Impedir sobrescrituras silenciosas.
- Al salir con cambios, ofrecer Guardar, Descartar o Seguir editando. Sin conexión, conservar el texto en memoria mientras sea posible e indicar el riesgo de perderlo. Tras reconectar, volver a comparar antes de guardar.

### F02 · Documentos y contexto · B

| Superficie | Tratamiento |
| --- | --- |
| Borradores | Crear y nombrar por la primera línea. Diferenciar un borrador guardado en Adar en el Mac de texto que sigue solo en memoria. Elegir destino, confirmar reemplazo o eliminar. |
| Markdown e imágenes | Leer el índice, tablas, tareas y código. Seguir cambios del agente sin perder posición. Abrir imágenes autorizadas con zoom y volver al documento. |
| Código e historial | Selecciones múltiples, ir a línea, historial y autoría por línea con salto al commit. «Preguntar al agente» pone la referencia en su mensaje y espera un envío explícito. |
| Acceso restringido | Diferenciar archivo binario, ignorado, sensible, enlace fuera del proyecto, ruta interna de Git y archivo eliminado. Mostrar solo contenido autorizado y una salida útil. |

> **Prueba.** Guardar una corrección en el móvil mientras un agente modifica el mismo archivo. Deben poder leerse ambas propuestas antes de decidir qué conservar.

## 15. Revisiones y pull requests

Distinguir la revisión privada del trabajo de un agente de los comentarios que se publican en un servicio. Mostrar siempre dónde se verá el mensaje y con qué cuenta se enviará.

### V01 · Antes de publicar · A

Desde el turno o el worktree, comparar con la base e incluir cambios sin commit. Identificar el rango revisado. Marcar archivos como vistos y anotar líneas. Terminar con un mensaje editable para el agente elegido. Mostrar vista previa y esperar Enviar. En la siguiente ronda, permitir ver solo lo que cambió desde la revisión.

### V02 · Bandeja de revisiones · A

- Reunir solicitudes de los proyectos autorizados. Filtrar por «Esperan mi revisión», «Sigo» y «Mías», con cambios desde la última lectura, comprobaciones y bloqueos.
- En el detalle, mostrar origen, destino, descripción, autor, conversación, commits, archivos y estado de integración. Saltar de un hilo a su línea y volver sin perder el borrador.
- Comentar una línea o rango, responder, proponer un cambio, resolver o reabrir hilos y marcar archivos vistos. Mostrar «Cambió después de verlo» cuando corresponda.
- Antes de publicar, revisar pendientes y elegir comentar, aprobar o solicitar cambios según el proveedor. Indicar si cada comentario se publica al instante. Ante un fallo parcial, identificar los ya publicados.

### V03 · Publicar e integrar · B

Crear una solicitud desde la rama, revisar origen y base, título, descripción y opciones disponibles. Abrirla en una rama o worktree, revisar checks y políticas, seleccionar método de merge y confirmar el último commit revisado. Si llegaron cambios, volver al diff. Ofrecer limpieza del worktree al finalizar.

Respetar las diferencias entre GitHub y Enterprise, GitLab, Bitbucket Cloud y Data Center y Azure DevOps. Usar «merge request» en GitLab. Diseñar sin proveedor, sesión caducada, sin permisos, borrador, cambios solicitados y merge bloqueado.

> **Prueba.** La persona distingue «Enviar al agente» de «Publicar revisión» y puede identificar qué comentarios serán visibles para otras personas antes de confirmar.

## 16. Enlaces, adjuntos y ajustes

Una ruta, una página o una imagen pueden pertenecer al Mac o al dispositivo móvil. En el punto de apertura, mostrar el origen y dejar claro qué dispositivo va a realizar la acción.

### T04 · Enlaces y vista web · B

- Tocar una ruta autorizada para abrir el archivo en la línea indicada, una imagen con zoom o un documento Markdown con su índice. Un enlace se abre por acción expresa. Tratar el texto impreso por la terminal como contenido sin privilegios.
- Ofrecer una vista web con dirección visible, Atrás, Adelante, Recargar y «Volver a la terminal». Indicar si la página se abrirá en el navegador del dispositivo. Mantener el contenido web aislado de los controles de Adar.
- Una URL con localhost en la terminal se refiere al Mac. Si el servicio privado ya está disponible para el móvil, ofrecer su destino verificado. En otro caso, explicar «Esta página solo está disponible en el Mac». No publicar puertos ni reenviar direcciones arbitrarias.
- Para compartir una captura con un agente, mostrar sesión, archivo y destino en el Mac antes de transferirlo. Permitir cancelar y retirar el adjunto. Añadirlo al mensaje solo si la integración lo admite. Esperar confirmación para enviarlo.

### P03 · Preferencias · B

| Dónde se aplica | Qué puede elegir la persona |
| --- | --- |
| En este móvil | Tema, tamaño de texto, fuente y cursor de terminal, ajuste de línea, modo de diff, columnas del grafo, avisos internos, bloqueo y atajos de teclado físico. |
| En el proyecto del Mac | Identidad local de Git, acciones disponibles, reglas de ramas, organización y opciones de sincronización según permisos. Distinguir ajustes compartidos de preferencias personales. |
| Solo en el Mac | Configuración de lanzadores, integraciones y secretos, confianza en carpetas, instalación del comando de Adar, aplicaciones predeterminadas y actualización del escritorio. Mostrar instrucciones cuando bloqueen una tarea. |

> **Prueba.** Tocar una URL local que imprime el servidor de desarrollo. La interfaz explica dónde se ejecuta y permite volver al punto exacto de la terminal sin exponer ese servicio a la red.

## 17. Basoa en pantallas pequeñas

El punto de partida es [Basoa, el sistema de diseño de Adar](https://adargit.com/es/diseno). Mantener la identidad de la aplicación de escritorio y adaptar la densidad al tacto. El código y el grafo necesitan espacio incluso cuando el teclado está abierto.

### Lenguaje visual

| Elemento | Criterio de diseño |
| --- | --- |
| Superficies | Tema del sistema, claro y oscuro. Fondo de contenido #0C0C0C de noche y #FBFAF8 de día. Separar barras, selección y contenido mediante grises neutros. |
| Tipografía | Geist para interfaz y Geist Mono para código, terminal, SHA y referencias. Peso máximo 600. Probar cuerpo de 16 y metadatos de 13 unidades escalables. Mantener el zoom de código independiente. |
| Acento | Helecho #C5F56A en oscuro y #3F6A06 para texto en claro. El color del proyecto identifica contexto, rama activa y acción principal. Reservar rojo para peligro y eliminaciones. |
| Estados | Conservar el orden de los seis colores del grafo. Usar forma, icono, signo o palabra además de color. La selección gris y la marca de HEAD deben distinguirse. |
| Componentes | Iconos Lucide, bordes visibles, etiquetas en frase normal y contadores solo cuando informan. Usar nombres concretos como «Borrar rama local» o «Cerrar sesión en el Mac». |

### Interacción y accesibilidad

- Objetivos táctiles propuestos de al menos 44 × 44 pt en iOS y iPadOS y 48 × 48 dp en Android. Adaptar zonas seguras, atrás del sistema, hojas, teclado y permisos a cada plataforma.
- Con teclado físico, definir el orden de foco y los atajos para cambiar de panel. Con ratón o trackpad, indicar qué separadores se pueden arrastrar. Ofrecer controles táctiles equivalentes y mantener visible qué panel recibirá la entrada.
- Verificar contraste de texto de al menos 4,5 a 1, texto ampliado, temas, reducción de movimiento, VoiceOver y TalkBack. Anunciar la rama, el tipo de nodo y sus padres. Ofrecer lectura lineal equivalente del grafo.
- Ninguna operación depende únicamente de pasar el puntero, pulsar largo, acertar en un nodo pequeño o arrastrar. Mantener foco y alternativa visible. Evitar que la salida de terminal monopolice el lector de pantalla.

> **Referencia en el repositorio.** Las variables están en `src/renderer/src/styles/theme.css`, las fuentes en `src/renderer/src/assets/fonts` y la marca en `site/public/assets`.

## 18. Casos para el prototipo

Usar los mismos datos ficticios en las distintas pantallas para que el equipo pueda probar una tarea de principio a fin. Cambiar solo el estado que afecta a cada prueba.

### Un proyecto en marcha

| Dato | Contenido de ejemplo |
| --- | --- |
| Dispositivos | MacBook de Ane conectado a la corriente. Probar con iPhone y teléfono Android, iPhone Duo y plegable Android, iPad y tableta Android. Preparar perfiles de lectura y control. |
| Grupo y proyectos | Tienda contiene api y web. Otro grupo tiene una segunda api. Existe una carpeta de notas sin repositorio. |
| Rama y worktree | En api, feature/pagos trabaja en api-pagos y sigue a origin/feature/pagos. La rama main está abierta en la carpeta principal. |
| Sesiones | Claude Code pide permiso para ejecutar pruebas. Codex trabaja en pagos. Otra sesión de Codex espera una respuesta en web. Una shell muestra la salida de las pruebas. |
| Archivos | src/payments.ts tiene dos bloques distintos y un cambio en la línea 42. tests/payments.test.ts ya está preparado. README.md tiene cambios sin preparar. |
| Historial | HEAD en a18f20c. El merge 0bc91d2 tiene como padres 34c7bf1 y 51ad8b3. Existe un stash y un tag v2.4.0. |
| Revisión | PR #84 «Evitar cobros duplicados» hacia main. Hay un hilo abierto en la línea 42. Tras la primera lectura llegan un commit y una comprobación fallida. |

### Variantes que rompen una maqueta ideal

Probar nombres de rama largos y parecidos, una ruta de ocho niveles, veinte agentes, una salida que avanza varias pantallas por segundo y un historial de 100.000 commits. Incluir texto ampliado y teclado visible en una pantalla compacta.

Preparar también un Mac recién vinculado sin proyectos, un repositorio vacío, otro sin remoto, una sesión que ya terminó y una cuenta sin permisos de escritura.

> **Coherencia.** Cuando se haga commit de una selección, actualizar los contadores de Cambios, el grafo y el detalle del agente. No cambiar el estado de otros proyectos ni atribuir al agente la edición de la persona.

## 19. Recorridos de validación

El prototipo debe permitir tomar decisiones y ver sus efectos. Validar los recorridos 1 a 8 en las tres distribuciones de la sección 02. Probar el recorrido 9 en iPhone Duo y plegables Android, y el 10 en iPad y tabletas Android. Las pruebas son independientes y pueden partir de distintas variantes del mismo proyecto.

| Recorrido | Resultado que se debe poder comprobar |
| --- | --- |
| 1 · Vincular | El QR caduca. Generar otro, comprobar el equipo en las dos pantallas y conceder solo lectura. En la app se entiende por qué no se puede escribir. |
| 2 · Responder | Llegar desde Agentes a una solicitud de Claude Code, inspeccionar el cambio y volver. Resolverla en el Mac mientras sigue abierta en el móvil. La segunda respuesta queda bloqueada. |
| 3 · Usar la terminal | Tocar la terminal, ejecutar pruebas, ocultar el teclado, buscar un error y abrir la línea 42. Al volver, el proceso sigue vivo. Escribir en el Mac detiene la entrada móvil. |
| 4 · Seguir una rama | Encontrar el merge, abrir su segundo padre y compararlo con HEAD. Volver a la fila original con las mismas referencias visibles. El checkout permanece intacto. |
| 5 · Editar y publicar | Corregir la línea 42. Retirar el archivo de pruebas de la preparación, preparar tres líneas de payments.ts y hacer commit. Se corta la red al hacer push. Comprobar el resultado sin repetirlo. |
| 6 · Resolver un conflicto | Abrir una operación en curso, comparar versiones, editar el resultado y continuar. Probar también el camino de cancelar la confirmación de Abortar. |
| 7 · Revisar | Anotar una línea en privado. Abrir la PR #84, publicar un comentario y recibir cambios nuevos antes del merge. El sistema exige revisar la versión vigente. |
| 8 · Desconectar | Cerrar la ventana del Mac, salir después con ⌘Q y abrir Adar de nuevo. Distinguir una sesión viva de una reabierta. Probar también revocar el acceso del dispositivo durante una lectura. |
| 9 · Plegar y desplegar | Empezar una respuesta a Codex en la pantalla exterior. Desplegar, consultar los cambios junto a la terminal y volver a plegar con la respuesta enfocada. Se conservan sesión, posición, cursor y texto sin enviar. |
| 10 · Redimensionar en tableta | Con ramas, grafo y detalle visibles, seleccionar el merge y abrir un diff. Reducir la ventana en multitarea hasta dejar un panel. El diff conserva la línea visible. Al ampliar, reaparecen la rama y el commit seleccionados. Repetir con tacto y con teclado y puntero. |

> **Regla de aceptación.** En cada paso la persona puede decir qué va a ocurrir, en qué destino, si ya ocurrió y cómo volver. Un resultado desconocido sigue apareciendo como tal hasta que se comprueba.

## 20. Entregables de diseño

Entregar un archivo de diseño navegable y un prototipo por plataforma. Organizar las pantallas con los identificadores de este documento. Mantener juntas la vista normal y sus variantes para que se puedan revisar sin reconstruir el flujo.

### Qué debe incluir la entrega

1. **Mapa y recorridos.** Destinos, entradas, jerarquía, comportamiento de Atrás y estados conservados. Incluir la parte de Settings de Adar Desktop y el primer uso en teléfono, plegable y tableta.
2. **Pantallas en alta fidelidad.** Diseñar A y B con sus estados clave. Prototipar los diez recorridos de la sección 19, con al menos una salida alternativa por recorrido.
3. **Biblioteca de componentes.** Navegación, selector de contexto, filas de sesión, teclado auxiliar, petición de permiso, carriles y nodos, referencias, diff, árbol, formularios, avisos y confirmaciones.
4. **Variantes.** Entregar las tres distribuciones en claro y oscuro para iOS, iPadOS y Android según el espacio disponible. Cubrir teléfonos pequeños y grandes, ambas pantallas de los plegables y tabletas en multitarea. Mostrar terminal, grafo, conflicto y diff en vertical y horizontal. Incluir teclado abierto, texto grande y acciones accesibles.
5. **Especificación para desarrollo.** Anotar gestos y sus alternativas, foco, truncado, permisos, cambios simultáneos, estados de carga y error. Marcar qué necesita una capacidad nueva del Mac y qué ocurre si falta.

### Decisiones que hay que validar en diseño

- Comparar entrada por tarea pendiente con recuperación de la última vista. Probar con una persona que trabaje solo con Git y otra con varios agentes simultáneos.
- Evaluar cuánto grafo conservar en vertical antes de ofrecer expansión. Verificar que se puede seguir un merge sin necesitar abreviaturas ambiguas de las ramas.
- Probar que escribir a un agente, añadir una línea y enviar se entienden sin explicación, y que «Cerrar terminal» se distingue con el teclado abierto. Verificar que salir de una vista no se confunde con terminar un proceso.

> **Listo para desarrollar.** Cada flujo tiene entrada, destino, permiso, resultado y recuperación explícitos. Las variantes bloqueadas indican cómo continuar. El prototipo demuestra que al plegar, girar o redimensionar se mantiene la tarea activa. El diseño no depende de que haya un servidor de Adar ni de que el dispositivo permanezca activo en segundo plano.
