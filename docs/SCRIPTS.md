# Scripts de Sniffies Profiles 1.3.3

El núcleo carga primero. Cada función es un script aparte. Un error de sintaxis solo salta ese script.

## 1. Núcleo

- Archivo: `assets/scripts/00-core.js`
- Estado por defecto: activo
- Resumen: Base común: API SNF, almacenamiento, puente, detección de filas y del mapa, panel de la esquina.

Carga primero. Crea window.SNF para los demás scripts: almacenamiento (SNF.storage), ajustes compartidos, detección de filas de chat (SNF.onRow), captura del mapa (SNF.onMap), secciones del panel (SNF.addPanelItem / SNF.addPanelSection), observador de cambios y snfDiag(). No cambia la página por sí solo, salvo el botón ★ y el panel vacío. Necesita document-start para enganchar el mapa antes de que se cree. Claves: snf.settings.v1, snf.corner.v1.

## 2. Fijados y notas

- Archivo: `assets/scripts/10-pins.js`
- Estado por defecto: activo
- Resumen: Estrella en cada chat para fijarlo arriba y añadir una nota.

Añade ☆/★ a cada fila de chat real (chat-list-vertical-item / tr.chatholder-row-item). Al tocar se fija arriba; mantener pulsado oculta el perfil (lista negra). La cabecera «★ Fijados» agrupa los fijados. En el panel: lista, ir, nota y quitar. Usa SNF.onRow, SNF.onTick, SNF.idOf y SNF.addPanelSection. Clave compartida entre sesiones: snf.pins.v1 (el puente la guarda en ámbito global). No necesita document-start. Depende de Núcleo.

## 3. Anuncios

- Archivo: `assets/scripts/20-ads.js`
- Estado por defecto: activo
- Resumen: Oculta la publicidad y colapsa el hueco negro que dejaba.

Busca zonas de anuncios (app-advertising-zone-*, app-chat-list-ad*, app-house-ads, filas [data-testid=sniffiesChatRow], iframes de redes) y sube hasta el ancestro que solo contiene el anuncio para ponerle display:none y anular height, min-height, padding, margin y flex-basis. También quita el marcador oscuro .placeholder-background. Usa SNF.onTick y el ajuste ads de snf.settings.v1. La app además bloquea hosts de anuncios en red siguiendo este mismo interruptor. No oculta chats reales ni marcadores del mapa. No necesita document-start. Depende de Núcleo.

## 4. Avisos de Plus

- Archivo: `assets/scripts/30-plus.js`
- Estado por defecto: activo
- Resumen: Añade una × para cerrar diálogos de Plus, upgrade o premium.

Busca diálogos y modales cuyo texto menciona plus, upgrade, premium o suscripción, y si son pequeños les pone un botón × que los oculta. Usa SNF.onTick y el ajuste upsell. No necesita document-start. Depende de Núcleo.

## 5. Zoom del mapa

- Archivo: `assets/scripts/40-zoom.js`
- Estado por defecto: activo
- Resumen: Desbloquea el zoom del mapa aunque MapLibre venga empaquetado y no sea global.

Sniffies crea el mapa con MapLibre empaquetado como módulo (clase Map importada, no window.maplibregl), así que el gancho antiguo del global no llegaba a la instancia. Núcleo captura el mapa con varias estrategias: setter del global si existe, registro de chunks webpack si existe, registro de vistas de Angular (Map.prototype.set), canvas WebGL y propiedades del contenedor, y Function.prototype.call/apply. Este script aplica setMaxZoom(24) y setMinZoom(0), los vuelve a aplicar en zoomend/moveend y muestra en el panel qué estrategia enganchó, con botón Reintentar. Usa SNF.onMap, SNF.retryMaps y SNF.mapStrategies. Necesita document-start para registrar las vistas de Angular antes de que se cree el mapa. Ajuste: zoom en snf.settings.v1. Depende de Núcleo.

## 6. Ocultar chateados

- Archivo: `assets/scripts/50-chatted.js`
- Estado por defecto: activo
- Resumen: Oculta de la lista los chats con los que ya hubo mensajes.

Observa fetch y WebSocket para anotar ids de conversaciones con texto, y oculta esas filas. Usa SNF.onTick y las filas detectadas por Núcleo. Clave: snf.chats.v1. Conviene document-start para enganchar la red antes de las primeras peticiones; si se activa en caliente, empieza a anotar desde ese momento. Depende de Núcleo.

## 7. Filtro de texto

- Archivo: `assets/scripts/60-filter.js`
- Estado por defecto: activo
- Resumen: Oculta chats cuyo texto coincide y resalta los que quieres ver.

Dos campos en el panel: «ocultar si contiene» y «resaltar si contiene», separados por comas. Usa SNF.onRow. Clave: snf.filter.v1. Ajuste filter. No necesita document-start. Depende de Núcleo.

## 8. Lista negra

- Archivo: `assets/scripts/70-blacklist.js`
- Estado por defecto: activo
- Resumen: Oculta perfiles marcados manteniendo pulsada la estrella.

Lee snf.black.v1, que Fijados rellena al mantener pulsada la estrella, y oculta esas filas. Usa SNF.onRow. Ajuste blacklist. No necesita document-start. Depende de Núcleo.

## 9. Modo compacto

- Archivo: `assets/scripts/80-compact.js`
- Estado por defecto: activo
- Resumen: Reduce el alto de las filas de chat.

Activa la clase snf-compact en <html>, que reduce padding y avatar de las filas. Usa SNF.onTick y el ajuste compact. No necesita document-start. Depende de Núcleo.

## 10. Favoritos

- Archivo: `assets/scripts/90-favorites.js`
- Estado por defecto: activo
- Resumen: Guarda perfiles con ♥ aunque todavía no hayas chateado con ellos.

Pone un botón ♥ en filas de chat, en la vista de perfil (app-profile, app-profile-panel, ruta /profile/:id), en tarjetas (app-cruiser-card) y en el popup del mapa. Guarda id, nombre, avatar y fecha en snf.favorites.v1, compartida entre sesiones por el puente (ámbito global, igual que los fijados). La lista «Favoritos» aparece en el panel y en el menú nativo ⇄. Al tocar una entrada abre /profile/:id. Se puede quitar con ×. Resalta marcadores y filas favoritas. Usa SNF.onRow, SNF.onTick y SNF.addPanelSection. No necesita document-start. Depende de Núcleo.

## 11. Copiar, pegar y reset

- Archivo: `assets/scripts/95-tools.js`
- Estado por defecto: activo
- Resumen: Copia o pega los fijados y restablece los ajustes.

Añade al panel los botones copiar, pegar y reset. Copiar pone el JSON de snf.pins.v1 en el portapapeles; pegar lo reemplaza; reset borra ajustes y filtros. Usa SNF.addPanelItem y SNF.storage. No necesita document-start. Depende de Núcleo.
