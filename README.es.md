<p align="center">
  <img src="build/icon.png" width="128" height="128" alt="Logo de Adar">
</p>

<h1 align="center">Adar</h1>

<p align="center">
  <b>Tu terminal, con el grafo y los archivos al lado.</b><br>
  Adar es una terminal gratuita y de código abierto para trabajar con agentes de IA como Claude Code y Codex, con un cliente de Git y un editor de archivos dentro. Para macOS, Windows y Linux.<br>
  GitHub, GitLab, Bitbucket, Azure DevOps o tu propio servidor.
</p>

<p align="center"><a href="https://adargit.com/es">adargit.com</a> · <a href="https://adargit.com/es/hoja-de-ruta">Hoja de ruta</a> · <a href="README.md">Read in English</a></p>

[Funciones](https://adargit.com/es/funcionalidades) · [Precios](https://adargit.com/es/precios) · [Seguridad y privacidad](https://adargit.com/es/seguridad) · [Sobre Adar](https://adargit.com/es/sobre-adar)

> *Adar* significa **rama** —y también **cuerna**— en euskera. El logo es un ciervo cuya cabeza es el `>` de una terminal.

![Captura de Adar](docs/screenshot.png)

Adar usa el `git` instalado en tu equipo, así que trabaja con las mismas credenciales que ya usas en la terminal:
claves SSH, llavero de macOS, `gh auth`, helpers de credenciales, Git LFS y hooks. Sin cuentas, sin servidores
intermedios y sin límites sobre qué repositorios puedes abrir. Cuando git necesita un usuario, un token o la passphrase
de una clave SSH, Adar te lo pide en un diálogo y git lo guarda con tu helper de credenciales habitual.

## Trabaja en varias ramas a la vez

- [Crea un worktree de Git](https://adargit.com/es/worktrees-de-git) para corregir un error en otra pestaña sin tocar tus cambios pendientes.
- [Ejecuta Claude Code o Codex](https://adargit.com/es/agentes) en la terminal integrada y recibe un aviso cuando necesiten tu intervención.
- [Revisa los cambios de un agente](https://adargit.com/es/revisar-codigo-generado-por-ia) antes de abrir un pull request, copia tus comentarios al chat y revisa solo lo que cambió después.
- [Recupera commits perdidos](https://adargit.com/es/recuperar-commits-perdidos) con el reflog tras un reset o el borrado de una rama.

## Funcionalidades

### Terminal y agentes

- **Tu propio shell, con un botón para cada agente**: Claude Code, Codex, Gemini CLI y Grok se lanzan en la carpeta del
  proyecto con la cuenta que ya usas. Divide la terminal, añade pestañas, suelta encima una captura.
- **Quién te necesita**: un punto en la pestaña del agente que espera tu respuesta o ha terminado, y una notificación que te
  lleva a esa terminal (Claude Code y un Codex actualizado, en macOS y Linux).
- **Lo que ha cambiado**: sobre la terminal de un agente, una pequeña tarjeta con los archivos que ha dejado sin commit.
  Lee ahí sus diffs, pregunta por una línea o haz commit de esos archivos y de nada más. Pliégala cuando te estorbe.
- **La página junto al agente**: haz ⌘-clic en una dirección de la terminal, como la del servidor local que acaba de
  arrancar tu agente, y se abre a la derecha, en Adar. Con ⇧ también, en tu navegador.
- **Todos los agentes en un sitio**: quién espera tu respuesta, quién trabaja y quién ha terminado, en todos tus
  proyectos, con lo que ha cambiado cada uno.
- **Terminales que vuelven**: cierra Adar o actualízalo y sus terminales se abren otra vez donde estaban, con cada Claude
  Code y cada Codex en su propia conversación (macOS y Linux).
- **Grupos de pestañas**: mantén juntos los repositorios de un proyecto (por ejemplo api, app y landing) bajo una
  etiqueta con nombre y color; pliégalos y vuelve a abrir el grupo entero con un clic desde la pantalla de inicio, el
  menú **+** o la paleta.
- **Un color y un icono para cada proyecto**: su propio logo, uno de una lista corta o tu SVG o PNG, desde el menú de la
  pestaña.
- **Desde el móvil**: [Adar para iPhone, iPad y Android](https://adargit.com/es/movil) te enseña los agentes que trabajan en tu Mac.
  Contéstales, lee lo que han cambiado y haz commit. En la [App Store](https://apps.apple.com/app/id6854216494) y en
  [Google Play](https://play.google.com/store/apps/details?id=com.overlayon.adar). Necesita Adar en macOS, y Tailscale en los dos dispositivos.

### Git

- **Grafo de commits** con carriles de colores, avatares, etiquetas de ramas, tags y remotos, tus cambios sin commit y stashes;
  una sola búsqueda para mensajes, autores, SHA, ramas y tags, y otras para archivos y código cambiado; scroll fluido en
  repos de decenas de miles de commits.
- **Desde tu última visita**: al volver tras unas horas, una línea sobre el grafo dice qué hay de nuevo, cuánto hizo un
  agente y qué pull requests te esperan.
- **Arrastrar y soltar** una rama sobre otra para hacer merge, rebase, fast-forward o push.
- **Revisión de pull requests** en GitHub, GitLab, Bitbucket y Azure DevOps. Sigue los hilos, marca archivos como
  vistos y consulta las revisiones pendientes de todos tus repositorios abiertos en una bandeja.
- **Tus cambios** en una lista, donde marcar un archivo es prepararlo (*stage*), o en dos, Changes y Staged. Por archivo, bloque
  o línea, y un stash de todo, de algunos archivos o solo de lo preparado (Git 2.35 o posterior).
- **Panel izquierdo**: ramas locales y remotas agrupadas en carpetas, tags, stashes y submódulos, con filtro,
  contadores ahead/behind y ocultar o aislar ramas en el grafo.
- **Staging** por archivo, por hunk o por líneas sueltas; descartar cambios; ignorar archivos.
- **Commits**: resumen + descripción, amend, “stage all & commit”, commit y push en un clic, mensaje de merge pre-rellenado y **editar el mensaje
  de cualquier commit de tu rama** desde el propio panel (con aviso y atajo de force push si ya estaba pusheado).
- **Diffs** unificados o lado a lado, solo los cambios o el archivo completo, con resaltado de sintaxis y cambios dentro
  de la línea; diff de imágenes; historial de un archivo y *blame*. Los archivos de un commit se leen uno tras otro,
  debajo del grafo, y cambian al pasar de un commit a otro.
- **Herramienta de conflictos** (cada lado y el resultado, que puedes editar) y banner para continuar, saltar o abortar merges, rebases,
  cherry-picks y reverts.
- **Rebase interactivo visual**: pick, reword, edit, squash, fixup, drop y reordenar arrastrando.
- **Remotos**: fetch (también en segundo plano), pull (ff-only / merge / rebase), push con upstream, force-push con lease,
  gestión de remotos y clonado con progreso.
- **Deshacer / rehacer** acciones git (checkout, commits, merges, rebases, pulls, ramas, tags, resets, stashes…).
- **Qué hacer ahora**: un botón principal que cambia con el repositorio — push, pull, crear un pull request — y, con todo
  en commits, los pasos que tienen sentido desde ahí.
- **Seguro por defecto**: las acciones destructivas piden confirmación y se pueden deshacer, y los repositorios cuya
  configuración haría que git ejecute comandos (hooks, `core.fsmonitor`, helpers de credenciales…) solo se abren si
  confías en ellos.

### Archivos y lo demás

- **Vista previa de Markdown**: lee un `.md` como se va a ver — el plan que acaba de escribir tu agente, un README —
  con su índice, tablas, listas de tareas y código resaltado, siguiendo el archivo mientras se escribe. Ábrelo desde el
  Finder (*Abrir con → Adar*), con `adar notas.md`, con ⌘-clic sobre su ruta en el terminal de Adar o con *Preview* en
  el diff de un archivo cambiado.
- **Editar archivos en Adar**: un arreglo rápido, un `.env` que tu agente no quiere tocar, una línea que has visto al
  revisar — sin abrir otro editor. La vista *Files* tiene el árbol del repositorio a la izquierda (con los archivos
  ignorados), el archivo en el centro y el panel de cambios a la derecha: editas, guardas, lo ves entre los cambios y
  haces commit. Abre un archivo con *Edit* en su diff, por su nombre en la paleta (⌘P), con ⌘-clic sobre una ruta que
  haya impreso tu agente (`src/main/index.ts:120` abre en esa línea) o con *Abrir con → Adar* desde el Finder. Colores
  de sintaxis, buscar y reemplazar, varios cursores, y las imágenes a la vista; un archivo que un agente reescribe mientras tanto nunca se
  sobrescribe sin avisarte. Es un editor, no un IDE: sin autocompletado ni servidor de lenguaje.
- **Icono en la barra de menús** (macOS): un punto cuando un agente te necesita. Al pulsarlo, tus agentes de todos los
  proyectos abiertos — quién te necesita, quién ha terminado, quién trabaja — y los proyectos con commits por subir o
  traer, cada uno con su botón. Notificaciones opcionales cuando un fetch trae commits nuevos a una rama.
- **Paleta de comandos** (⌘P), pestañas para varios repos, temas oscuro y claro, atajos.
- **Actualizaciones** desde GitHub Releases (*Adar → Check for Updates…*).

Adar es un proyecto independiente, inspirado en la experiencia de uso de GitKraken y desarrollado desde cero.
No contiene código, recursos ni marca de GitKraken y no tiene relación con GitKraken ni con Axosoft.
[Compara Adar y GitKraken Desktop](https://adargit.com/es/alternativa-a-gitkraken).

## Descarga

Descarga la versión para tu sistema desde la [página de Releases](https://github.com/mikelgarciaurbina/adar/releases/latest)
(o desde [adargit.com](https://adargit.com/es#descarga)). La app de macOS está firmada y notarizada por Apple; el
instalador de Windows aún no está firmado, así que en Windows la primera vez hace falta un paso más.

### macOS

`Adar-<versión>-arm64.dmg` (o `.zip`), hecha para **Macs con Apple Silicon** (M1 o posterior); los Mac con Intel no
están soportados.

Abre el `.dmg` y arrastra **Adar** a **Aplicaciones**. Adar está firmada con un Developer ID de Apple y notarizada,
así que la primera vez macOS solo pregunta si quieres abrir una app descargada de Internet: pulsa **Abrir**. A partir
de ahí, Adar se actualiza sola (*Adar → Check for Updates…*).

Adar requiere un Mac con Apple Silicon, **macOS 13 Ventura o posterior** y Git 2.26+.
Instala Git con `xcode-select --install` o `brew install git`.

### Windows

`Adar-<versión>-win-x64.exe`, para Windows 10 y 11 de 64 bits. Ejecútalo: instala Adar para tu usuario (sin permisos
de administrador) y la añade al menú Inicio. El instalador aún no está firmado, así que la primera vez SmartScreen
puede decir "Windows protegió su PC"; pulsa **Más información** y luego **Ejecutar de todas formas**.

Requisitos: Git for Windows 2.26+ ([git-scm.com](https://git-scm.com/downloads/win) o `winget install Git.Git`).

### Linux

`Adar-<versión>-linux-x86_64.AppImage` para casi cualquier distribución, o `Adar-<versión>-linux-amd64.deb` para
Debian, Ubuntu y derivadas (solo x64). Desde la carpeta donde lo hayas descargado:

```bash
chmod +x Adar-<versión>-linux-x86_64.AppImage && ./Adar-<versión>-linux-x86_64.AppImage
# o bien
sudo apt install ./Adar-<versión>-linux-amd64.deb
```

Requisitos: Git 2.26+ de tu gestor de paquetes (`sudo apt install git`…); el AppImage también necesita FUSE 2
(`libfuse2`).

En Windows y Linux, Adar te avisa cuando sale una versión nueva, y su botón **Download** abre la página de la versión:
ejecuta el nuevo instalador, sustituye el AppImage o instala el nuevo `.deb`.

## Línea de comandos

Abre un repositorio en Adar desde la terminal, como `code .` o el `gk` de GitKraken:

```bash
adar              # el repositorio de la carpeta actual
adar ~/code/app   # cualquier carpeta dentro de un repositorio
adar ~/code/shop  # una carpeta con varios repositorios: los abre como grupo de pestañas
adar docs/plan.md # un archivo Markdown: muestra su vista previa
adar src/app.ts   # cualquier otro archivo de texto: lo abre para editar
```

Instala el comando una vez desde **Adar → Install Command Line Tool…** (o *Settings → General*). Enlaza `adar`
en `/opt/homebrew/bin` o `/usr/local/bin` (solo pide tu contraseña si ninguno es escribible). Si Adar ya está abierta,
el repositorio se abre en una pestaña nueva. También puedes soltar una carpeta sobre el icono de Adar en el Dock
o sobre la barra de pestañas; si la sueltas en un grupo, entra en él.

## Desarrollo

```bash
git clone https://github.com/mikelgarciaurbina/adar.git
cd adar
npm install
npm run dev        # app de escritorio con recarga en caliente
npm run web        # la misma interfaz en el navegador: abre la URL http://127.0.0.1:5898/#t=… que imprime
npm run typecheck
npm test           # tests unitarios y de integración sobre repos git temporales
npm run dist       # genera release/Adar-<versión>-arm64.dmg y .zip
npm run dist:win   # instalador de Windows x64 (release/Adar-<versión>-win-x64.exe)
npm run dist:linux # AppImage y .deb de Linux x64
```

La arquitectura, las convenciones y las herramientas de test (incluidas las pruebas guionizadas de la app real) están
en [AGENTS.md](AGENTS.md). El flujo para contribuir está en [CONTRIBUTING.md](CONTRIBUTING.md).

### Publicar una versión

Al subir un tag `v*`, GitHub Actions compila la app para macOS, Windows y Linux y publica una release; las copias
instaladas la detectan con el actualizador integrado:

```bash
npm version 0.4.0   # actualiza package.json y crea el tag v0.4.0
git push origin main --tags
```

## Roadmap

Consulta [ROADMAP.md](ROADMAP.md) para ver qué está disponible y qué tenemos previsto añadir.

## Licencia

[MIT](LICENSE) © Mikel García
