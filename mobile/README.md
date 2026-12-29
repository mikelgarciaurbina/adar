# Adar Mobile

Retoma desde el móvil una sesión abierta en el Mac. Los procesos, los archivos y Git siguen en Adar Desktop. El móvil controla el trabajo autorizado y mantiene su propia navegación.

**Cliente en desarrollo** para iOS, iPadOS y Android. Usa React Native, Expo y TypeScript. El servicio integrado en Adar Desktop para macOS escucha en la IP privada de Tailscale. El enlace necesita aprobación en el Mac. La terminal y los cambios de Git son reales, así que para probarlo conviene usar un proyecto de prueba.

## Probarlo sin abrir un proyecto real

Con las [dependencias locales instaladas](docs/DESARROLLO.md#preparar-el-entorno), ejecuta `npm --prefix mobile run demo` desde la raíz en el Mac. Se abre Adar Desktop con un perfil temporal y un repositorio llamado `Demo-Adar`. El acceso empieza desactivado. Sigue los pasos de conexión y comparte solo **Status and history** para probar el grafo.

Sal con ⌘Q para descartar la copia temporal. Cada ejecución necesita un vínculo nuevo. Las terminales tienen acceso a tu cuenta del Mac aunque el proyecto sea de prueba.

## Cómo conectarse

1. Instala y conecta Tailscale en ambos dispositivos. Comprueba que pueden comunicarse por la red privada.
2. En Adar Desktop, abre **Settings → Mobile**. Activa el acceso, revisa la IP y pulsa **Allow and enable**. Si quieres que el Mac siga disponible mientras se apaga la pantalla, activa **Prevent idle sleep while sharing**.
3. Pulsa **Show QR code** y escanéalo desde Adar Mobile. Si la cámara no está disponible, utiliza **Usar código** e introduce la IP, la huella y el código de ocho cifras.
4. Comprueba las seis cifras en las dos pantallas. En el Mac, marca **Select all projects** o elige **By group** o **Custom**. Cada proyecto nuevo empieza con **Status and history**. Para dar acceso completo, activa **Read**, **Edit** y **Run & publish**. La última opción permite ejecutar órdenes con tu cuenta del Mac, incluso fuera de las carpetas compartidas. Revisa **Review access** antes de aceptar.
5. Puedes cerrar la ventana y bloquear el Mac. El reposo y ⌘Q interrumpen la conexión. Para retirar el acceso de un dispositivo, pulsa **Revoke** en el Mac.

Para cambiar los permisos de un dispositivo, abre **Settings → Mobile → Access** en el Mac. Consulta la [tabla de permisos](docs/DECISIONES.md#quién-autoriza-cada-acción) y la [guía de desarrollo](docs/DESARROLLO.md) para compilar ambos clientes. El vínculo funciona sin Serve, dominios, certificados públicos ni servidores de Adar.

## Por dónde empezar

| Si necesitas… | Abre |
| --- | --- |
| Entender el alcance, los permisos y las decisiones pendientes | [Decisiones de producto y tecnología](docs/DECISIONES.md) |
| Consultar las tecnologías, el protocolo y la organización del código | [Arquitectura](docs/ARQUITECTURA.md) |
| Instalar, compilar y probar la app | [Guía de desarrollo](docs/DESARROLLO.md) |
| Saber qué se probó en cada entorno y qué falta validar | [Verificación de Adar Mobile](docs/VERIFICACION.md) |
| Consultar una función o su criterio de aceptación | [PRD](docs/PRD.md) y [correspondencia entre requisitos y pantallas](design/especificacion.html#cobertura) |
| Trabajar como agente en este directorio | [AGENTS.md](AGENTS.md) |

## Diseño vigente

Abre [la galería](design/index.html) en un navegador local. También puedes ejecutar `open mobile/design/index.html` desde la raíz del repositorio en macOS. Los recursos están incluidos. El [prototipo](design/prototipo.html) usa datos ficticios.

| Pantallas | Referencias |
| --- | --- |
| [Teléfonos](design/index.html#movil) · [Plegables](design/index.html#plegable) · [Tabletas](design/index.html#tablet) · [Mac](design/index.html#mac) | [Navegación](design/mapa.html) · [Componentes](design/componentes.html) · [Especificación](design/especificacion.html) · [Recorridos](design/recorridos.html) |

Busca por identificador del PRD. Por ejemplo, `M02` reúne las variantes de vinculación. El [recorrido 1](design/recorridos.html#r1) las sitúa junto a la autorización en el Mac.
