# Surf Alpha · parche de la comunidad

[English](README.md) · **Español**

Una edición parcheada y no oficial del navegador **Surf alpha 0.5.18** de [Deta](https://deta.surf) para Windows, para que siga funcionando después de que Deta apagara los servidores de los que dependía la alpha. Se instala encima de la alpha original (mismo identificador de aplicación) o desde cero, y no lleva datos personales de nadie: cada persona empieza con un Surf nuevo.

> **No oficial.** Este proyecto no tiene relación con Deta GmbH, ni cuenta con su respaldo ni con su soporte. «Surf», su logotipo y el nombre y los logotipos de Deta son de Deta. La alpha es software de código cerrado de Deta, redistribuido aquí con permiso de su autor. Ver [NOTICE](NOTICE).
>
> El Surf de código abierto de [github.com/deta/surf](https://github.com/deta/surf) (1.x, Apache-2.0) es otro producto, posterior. Este repositorio trata solo de la **alpha 0.5.18**.

- **Descarga:** `Surf-0.5.18-patched-v2.3-setup.exe` en la página de [Releases](../../releases) (unos 250 MB). Compruébalo con `SHA256SUMS.txt` (ver [Comprobar la descarga](#comprobar-la-descarga)).
- **Sistema:** Windows 10 / 11 de 64 bits.
- **Idioma:** interfaz en español e inglés. Sigue el idioma de Windows (español si Windows está en español, inglés en los demás casos); se puede cambiar cuando quieras en *Ajustes → General → Idioma*.

---

## Qué mejora frente a la alpha original

### Arranque y estabilidad
- **Arranque unas 2 veces más rápido** en nuestras pruebas (ventana en ~1,8 s en lugar de ~5 s): la alpha esperaba varios segundos a un servidor de Deta muerto en cada inicio; ahora esa comprobación se responde en local.
- **Abrir un enlace o un archivo desde otra aplicación ya no rompe el motor de Surf** (antes lo cerraba una segunda instancia).
- **Vigilante del motor:** si el motor interno de Surf se cae, se vuelve a arrancar.
- **Varios Surf en el mismo PC no se pisan:** al reiniciar el motor solo se cierra el de *este* perfil, no el de todos los Surf del equipo.
- **Primer uso sin los servidores de Deta:** la bienvenida ya no se queda esperando un correo de verificación que nunca llega.
- **Se acabaron los cierres con algunos vídeos de YouTube** (v2.3): el bloqueador de anuncios integrado podía cerrar el navegador entero justo después de un anuncio.

### CPU y memoria
- **El motor de indexado ya no satura el procesador:** usaba un hilo por cada núcleo para cada página; ahora usa 2 hilos y prioridad baja.
- **Mucha menos memoria con textos largos:** el motor procesaba hasta 256 trozos de golpe (más de 3 GB con la transcripción de un vídeo largo); ahora trabaja en tandas pequeñas (unos 600 MB en el mismo caso).
- **Las notas no se reprocesan en cada pulsación**; se guardan 2 s después del último cambio.
- **Base de datos interna compactada** y cachés limpias al arrancar.
- **Modelo de búsqueda local pequeño** (inglés) en lugar del multilingüe: unos 900 MB menos de RAM en el motor.
- **Ahorro de memoria** (*Ajustes → Avanzado*): las pestañas que no usas durante un rato se descargan y se recargan al volver (por defecto 1 minuto; 5/15/30/60 minutos o desactivado). Nunca la pestaña que estás viendo ni las que suenan.
- **«Preparar el contexto de la pestaña solo al preguntar»** (*Ajustes → Avanzado*, activado por defecto): cambiar de pestaña o abrir una nota ya no hace trabajar al motor; la pestaña se prepara solo cuando le preguntas algo a la IA.

### IA con modelos actuales y tu propia clave
- La IA de serie de Surf funcionaba con la cuenta de Deta, que ya no existe. Pon **tu propia clave** en *Ajustes → IA*: **OpenAI** o **Anthropic (Claude)**. Una clave por proveedor sirve para todos sus modelos.
- Modelos actuales en la lista (Claude Opus 5.5, Fable 5.1, Sonnet 5.5, Haiku 5.5; GPT-6 Astra, GPT-6.1 Sol, GPT-6 Luna, GPT-5.5, GPT-5.4 nano) y cualquier modelo futuro como modelo personalizado a través del puente local (`http://127.0.0.1:47654/anthropic/v1/chat/completions` u `…/openai/v1/chat/completions`).
- Los modelos GPT-5 y posteriores funcionan (la alpha enviaba un parámetro antiguo que OpenAI rechaza; el puente lo traduce).
- **Búsqueda con IA estilo Arc:** escribe `? tu pregunta` en la barra de direcciones para obtener una página con la respuesta, y el buscador **«Navegar por mí ✨ (IA)»**, que usa el modelo que tengas elegido.
- Sin clave, todo lo demás (navegar, pestañas, notas, escritorio) funciona igual.

### Extensiones
- **Los permisos de las extensiones se guardan** al reiniciar (por ejemplo, Proton Pass).
- **Las ventanas emergentes de las extensiones** ya no salen diminutas (25×25 px) ni se cierran solas.
- **Las páginas de opciones de las extensiones** se abren en su propia ventana (antes no se abrían).
- Funcionan extensiones que fallaban al arrancar (por ejemplo, SponsorBlock).

### Webs
- **Los PDF abiertos desde el Explorador** se ven con el visor de Surf en lugar de en blanco.
- **Identificador de Chrome normal:** Proton Mail/Pass ya no entran en un bucle de inicio de sesión.
- **Inicio de sesión de Google** (v2.3, experimental, activado por defecto): Google a veces bloquea los navegadores basados en Electron como Surf («Es posible que el navegador o la aplicación no sean seguros»). Este parche lo arregla presentando Surf como Firefox solo en `accounts.google.com` (en el resto sigue siendo Chrome). Se desactiva con `"google_login_ua": false` en `%APPDATA%\Surf\surf-fixes.json`.
- **YouTube:** las transcripciones vuelven a funcionar (para resumir vídeos y preguntar sobre ellos), y el bloqueador de anuncios ya no rompe los clics de YouTube ni de ChatGPT.
- **Enlaces a otras aplicaciones** (por ejemplo, abrir TIDAL o Steam desde una web) preguntan antes y recuerdan tu respuesta.
- Las fotos del escritorio que salían giradas respetan su orientación; las imágenes grandes se reducen para no hinchar el perfil.

### Aspecto
- **Temas** en *Ajustes → Apariencia*: Predeterminado, Oscuro OLED, Alto contraste, **Cristal 1 (oscuro)**, **Cristal 2 (tintado con tu fondo)** y **CSS propio**.
  - Con los temas de cristal, la ventana de Ajustes y las notas a pantalla completa también son de cristal, con tu fondo de Surf desenfocado detrás.
- **Barra superior plegable** (se oculta y aparece al acercar el ratón).
- **Limpiador de YouTube:** oculta Shorts y Playables (activado por defecto) y, si quieres, las recomendaciones.

### Notas
- **Exportar notas:** en el menú de los tres puntos de una nota (barra lateral o pantalla completa) está **Exportar a…** → **PDF** (A4, con el estilo del bloc de notas, sin tablas cortadas entre páginas), **Markdown** o **página web (HTML)** de un solo archivo.

### Privacidad
- **Telemetría desactivada**; se cortan las llamadas a los servidores muertos de Deta.
- **Actualizador automático desactivado** (apuntaba a servidores de Deta apagados).
- Las listas del bloqueador de anuncios se guardan en caché y se renuevan cada semana.
- Registro de diagnóstico en `%APPDATA%\Surf\logs\main.log` (no sale de tu PC; el motor registra a nivel `info`).

---

## Instalación

1. Descarga `Surf-0.5.18-patched-v2.3-setup.exe` y ejecútalo.
2. El instalador **no está firmado digitalmente**, así que Windows SmartScreen puede mostrar *«Windows protegió tu PC»*. Pulsa **Más información → Ejecutar de todas formas**.
3. Elige la carpeta (por defecto `C:\Program Files\Surf`) y acepta el aviso de administrador. Se crean accesos directos en el escritorio y en el menú Inicio.

**Encima de la alpha original (o de una versión parcheada anterior):** cierra Surf antes. El instalador sustituye el programa porque usa el mismo identificador de aplicación. Tus datos en `%APPDATA%\Surf` (pestañas, notas, ajustes, claves) se conservan.

**Desde cero:** en el primer arranque la bienvenida pide un correo. Los servidores de verificación de Deta ya no existen, así que esta edición se salta ese paso:
1. Escribe cualquier correo (no se envía a ningún sitio), marca la casilla y pulsa el botón de verificación. Pasa solo a la siguiente pantalla.
2. Completa o salta el resto (perfil, importar, idioma, diseño).
3. Pulsa el botón final. Surf se reinicia una vez y se abre.

En el primer arranque Surf descarga su pequeño modelo de búsqueda local (unos 65 MB, de Hugging Face), así que esa primera vez hace falta conexión a internet.

Si falta el runtime de Visual C++, el instalador lo descarga de Microsoft (`aka.ms/vs/17/release/vc_redist.x64.exe`), igual que el instalador original de Deta.

## Comprobar la descarga

En PowerShell:

```powershell
Get-FileHash .\Surf-0.5.18-patched-v2.3-setup.exe -Algorithm SHA256
```

El resultado tiene que coincidir con la línea de `SHA256SUMS.txt` de la misma versión.

## Desinstalar / volver a la alpha original

- **Desinstalar:** Configuración de Windows → Aplicaciones → **Surf** → Desinstalar. Tus datos en `%APPDATA%\Surf` se conservan; borra esa carpeta a mano si quieres eliminarlos también.
- **Volver a la alpha original:** desinstala esta edición e instala el instalador original 0.5.18 de Deta, si lo conservas (aquí no se distribuye). Ten en cuenta que:
  - La alpha original sigue dependiendo de los servidores de Deta: un perfil **nuevo** no pasa de la bienvenida, la IA no funciona igual y el arranque es más lento.
  - Esta edición cambió el modelo de búsqueda local al inglés y apartó el índice antiguo (`sffs_backend\index.usearch.bak-…`); la alpha original volverá a crear su índice y a descargar su modelo multilingüe.
  - Los archivos propios del parche en `%APPDATA%\Surf` (`surf-fixes.json`, `surf-fixes-ui.json`, `extension-permissions.json`, `external-protocols.json`, `surf-fixes-desktop-bg.*`, `logs\main.log`) se pueden borrar; la original los ignora.

## Uso de la red

Además de las webs que visites, esta edición solo se conecta a:
- el proveedor de IA cuya clave hayas puesto, solo cuando usas la IA;
- YouTube, para las transcripciones; DuckDuckGo, para «Navegar por mí»;
- Hugging Face, una vez, para el modelo de búsqueda local; los servidores de las listas del bloqueador, cada semana;
- Microsoft, solo durante la instalación y solo si falta el runtime de Visual C++.

Solo escucha en `127.0.0.1` (puentes locales en los puertos 47654, 47655 y 47656, y un puerto local aleatorio que responde a la comprobación de activación muerta).

## Limitaciones conocidas

- Es una **alpha** de un producto que Deta abandonó: puede haber fallos.
- Lo que dependía de los servidores de Deta (cuenta, sincronización, IA incluida, actualizaciones) ya no existe.
- Si usas el chat justo al abrir un vídeo de YouTube, a veces responde sin el vídeo; espera 3-5 s tras abrirlo.
- El modelo de búsqueda local está pensado para inglés (preguntar a la IA en español funciona igual; solo afecta a la búsqueda semántica interna de Surf).
- Solo Windows. El instalador no está firmado (aviso de SmartScreen).

## Qué hay en este repositorio

- [`patches/`](patches/): el código propio del parche (MIT), tal como va dentro de `resources\app.asar` (`out/main/surf-fixes/*.js`, el cargador y la tabla de traducción). El código de Deta **no** se incluye.
- [`docs/PATCHES.md`](docs/PATCHES.md): qué hace cada parche y qué archivos de Deta se tocaron (descrito, no copiado).
- [`docs/BUILD.md`](docs/BUILD.md) y [`build/package.json`](build/package.json): cómo se genera el instalador.
- [`CHANGELOG.md`](CHANGELOG.md), [`LICENSE`](LICENSE) (MIT, solo para los archivos de este repositorio), [`NOTICE`](NOTICE).

El instalador se publica solo en **Releases**, nunca dentro del repositorio.

## Créditos

- **Surf** y la alpha 0.5.18: [Deta](https://deta.surf). Gracias al autor de Surf por permitir compartir la alpha.
- Construido sobre Electron/Chromium y las librerías de código abierto que trae la alpha (licencias en `LICENSES.chromium.html` y dentro de `app.asar`).
- Parches: la comunidad de Surf.
