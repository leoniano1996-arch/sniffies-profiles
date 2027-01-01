# Sniffies Profiles para iPhone (Safari) · 1.4.0

Versión para iPhone del userscript **Sniffies Profiles 1.4.0**, con las mismas funciones que la app de Android salvo las que dependen del WebView nativo (ver [Diferencias con Android](#diferencias-con-android)). Se ejecuta en Safari con la extensión gratuita **Userscripts**.

> **Aviso:** proyecto **no oficial**, sin afiliación con Sniffies. Úsalo bajo tu propia responsabilidad y revisa las condiciones del servicio.

> ⚠️ **Riesgo de suspensión:** cambiar la ubicación de la cuenta con la API (`PUT /api/visitor/current/location`) puede infringir las condiciones de Sniffies y provocar la **suspensión de la cuenta**. Está **desactivado por defecto**; hay que activarlo en **Ubicaciones**, confirmar cada cambio y esperar al menos **60 segundos** entre cambios. **Volver a mi ubicación real** restaura tu ubicación.

## Instalación

1. Instala **Userscripts** desde la App Store: <https://apps.apple.com/app/userscripts/id1463298887>.
2. Abre **Ajustes › Apps › Safari › Extensiones › Userscripts** (en versiones anteriores: **Ajustes › Safari › Extensiones**), actívala y dale permiso para **sniffies.com** (Permitir / Siempre permitir).
3. Abre Userscripts una vez y elige la carpeta donde guardará los scripts, si te lo pide.
4. En Safari, abre el enlace directo del script:
   **<https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/ios/Sniffies.user.js>**
   Toca el icono de extensiones (pieza de puzle o «aA») › **Userscripts** › **Install** / **Instalar** y confirma.
5. Abre <https://sniffies.com> y toca el **logotipo de Sniffies** (insignia ★) para abrir el panel.

Requiere **iOS 17 o superior** (los perfiles de Safari, usados para varias cuentas, existen desde iOS 17).

### Actualizaciones
El script declara `@updateURL` y `@downloadURL` apuntando al mismo enlace raw, así que Userscripts puede detectar versiones nuevas. También puedes volver a abrir el enlace e instalar encima.

## Varias cuentas
En iPhone no hay selector de sesiones dentro de la app. Para usar varias cuentas, crea **perfiles de Safari** (Ajustes › Apps › Safari › Nuevo perfil). Cada perfil tiene sus propias cookies y su propio almacenamiento, así que cada cuenta queda separada, igual que los datos guardados por el script (fijados, favoritos, ubicaciones…). Activa la extensión Userscripts también en cada perfil si Safari lo pide.

## Funciones
- Panel desde el **logotipo de Sniffies**; no hay botones flotantes.
- **Cuentas:** al inicio del panel del logotipo muestra la cuenta activa y permite guardar una lista local de cuentas y perfiles de Safari. El cambio de perfil se hace en Safari; también puedes cerrar la sesión de Sniffies para entrar con otra cuenta. El chat unificado solo está disponible en Android: en iPhone, **Bandeja rápida** muestra únicamente la cuenta activa.
- **Fotos públicas:** prioriza fotos SFW y desenfoca las fotos públicas NSFW hasta que toques para verlas.
- **Modo seguro:** desactivado por defecto. Detiene las llamadas a la API del script. Si la API cambia, Cercanos y Bandeja rápida muestran el contenido de la página.
- **Cercanos** (perfiles cercanos con ficha completa) y **Bandeja rápida** (leer conversaciones y mensajes sin enviar nada ni marcarlos como leídos), usando la API de Sniffies con tu sesión de Safari.
- **Fijados** con estrella dorada ★ en la pestaña de fijados de Sniffies, notas y lista negra.
- **Favoritos** en la barra inferior, en lugar de Plus.
- **Ubicaciones** en la barra inferior: ubicaciones guardadas con nombre, búsqueda de ciudades o direcciones, historial y cambio opcional por API con las protecciones indicadas arriba.
- **Ocultar mi foto / Mostrar mi foto** en la cabecera del chat y en el menú «…».
- Sin anuncios (sin dejar espacio vacío), avisos de Plus ocultos, zoom del mapa, filtro de texto, ocultar chateados y modo compacto.
- Archivo local de chats, historial de perfiles, copiar/pegar ajustes.
- **Tweaks** (Native Spacing, MIT) y **Detectar medios** (Detector de Mídia, MIT), desde el panel del logotipo.

Los datos se guardan en el almacenamiento local de Safari (`localStorage`) del perfil en uso.

## Diferencias con Android
| Función de Android | En iPhone |
| --- | --- |
| Cambio de sesiones dentro de la app | Se usan perfiles de Safari (una cuenta por perfil). |
| Override de GPS local (ubicación simulada en la geolocalización) | No incluido. Para cambiar dónde te ven, usa el cambio por API de **Ubicaciones** (opcional, con aviso). Mover el mapa a una ubicación guardada sigue funcionando. |
| Búsqueda de ubicaciones mediante el puente nativo | La búsqueda consulta Nominatim (OpenStreetMap) directamente desde Safari. |
| Bloqueo de anuncios a nivel de red | Solo ocultación en la página (sin espacio vacío). |
| Permisos de subida de fotos, bloqueo de descargas | Los gestiona Safari. |
| Escalado inmersivo y ajuste del viewport | Los gestiona Safari. |
| Editor de scripts dentro de la app | No incluido; se edita el archivo en Userscripts. |
| Botón Atrás de Android para cerrar hojas | Cada hoja se cierra con su botón ×. |

No incluye «Sniffies Full Suite» (sin licencia).

## Licencia
GPL-3.0, igual que el resto del repositorio. Native Spacing y Detector de Mídia conservan su licencia MIT.

## Idioma

La interfaz añadida está en español e inglés. Por defecto usa el idioma del navegador (inglés si empieza por `en`; si no, español). En el panel del logotipo, el selector **Idioma** permite elegir Automático, Español o Inglés; se guarda y se aplica al momento. No traduce los textos propios de Sniffies.
