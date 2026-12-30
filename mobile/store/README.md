# Adar Mobile en las tiendas

Todo lo que piden App Store Connect y Play Console para publicar la app, en inglés. Requisitos leídos en las páginas oficiales el 30 de diciembre de 2026.

Abre `index.html` en el navegador para ver todas las imágenes y copiar cada texto con un botón.

## Qué hay

| Carpeta o archivo | Para qué |
| --- | --- |
| `apple/listing.md`, `google/listing.md` | Los textos de cada ficha, con lo que ocupan y su límite |
| `apple/forms.md`, `google/forms.md` | Qué responder en los formularios: privacidad, edad, cifrado, seguridad de los datos |
| `apple/iphone-medium-1206x2622` | **Obligatorias.** iPhone |
| `apple/ipad-13-inch-2752x2064` | **Obligatorias.** iPad |
| `apple/iphone-large-1320x2868` | Opcionales. iPhone grande |
| `apple/iphone-duo-outer-1398x2034` | iPhone Duo cerrado. Obligatorias desde abril de 2027 |
| `apple/creative-assets` | Opcionales. Cabecera de la página, resultados de búsqueda y universal |
| `google/icon-512x512.png`, `google/feature-graphic-1024x500.png` | **Obligatorios** |
| `google/phone-1440x2560` | **Obligatorias.** Teléfono |
| `google/tablet-2560x1440`, `google/foldable` | Recomendadas. Sin texto añadido, como pide Google para pantallas grandes |

Los nombres de los archivos llevan el orden en que se suben. En iPhone, las tres primeras son las que salen en la búsqueda.

## Antes de publicar

1. **El nombre.** Decidir si la app sale como «Adar». El identificador `com.overlayon.adar` no se puede cambiar después.
2. **Firma de Android.** Compilar con EAS (`eas build --platform android`), que crea y guarda la clave. Una compilación local de `release` se firma con la clave de depuración y Google la rechaza.
3. **Privacidad.** Subir a `main` la página `adargit.com/privacy` (`site/src/i18n/privacy.ts`). La app ya la enlaza, en Settings y en la primera pantalla.
4. **Vídeo para los revisores.** Un revisor no tiene un Mac con Adar y Tailscale. El vídeo enseña el recorrido entero, desde la vinculación hasta un commit.
5. **Los huecos.** Rellenar lo que está entre corchetes: contacto y enlace al vídeo.
6. **Cuenta de Google.** Una cuenta personal nueva necesita 12 probadores durante 14 días antes de poder publicar.

Falta el iPhone Duo **abierto** (2007 × 2853). Las capturas salen del simulador y desplegarlo solo se puede hacer a mano en Device Hub.

## Rehacer las imágenes

```sh
cd source
python3 export.py            # todas, y después las comprueba
python3 export.py apple ipad # una carpeta
python3 export.py check      # solo comprobar medidas, transparencia, peso y número
python3 listings.py          # textos, límites e index.html
```

Los textos están en `source/texts.json` y `source/alt-texts.json`; las composiciones, en `source/sets.js`; las capturas de la app, en `source/captures/`. Son de la app real con un proyecto inventado y un modelo simulado. Hacen falta Google Chrome, Node y Python con Pillow.
