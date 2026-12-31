# Selectores

Actualizado en 1.3.2 tras revisar el código público de sniffies.com (bundle principal y chunks,
21 dic 2026). Las filas de chat las pinta Angular con componentes propios.

## Estructura real de una fila de chat

```html
<table class="chatholder">
  <tbody>
    <chat-list-vertical-item id="<userId>">        <!-- id = conversation.user._id -->
      <tr class="chatholder-row-item">
        <td class="avatar-column">
          <app-chat-avatar-container><app-avatar>
            <div class="avatar-img" style="background-image:url(...)"></div>
          </app-avatar></app-chat-avatar-container>
        </td>
        <td class="conversation-content-container">
          <div class="content-preview" data-testid="msgConversationPreview">…último mensaje…</div>
        </td>
      </tr>
    </chat-list-vertical-item>
    <app-chat-list-ad-runtime>
      <tr data-testid="sniffiesChatRow" class="chatholder-row-item">…anuncio…</tr>
    </app-chat-list-ad-runtime>
  </tbody>
</table>
```

| Uso | Selector actual | Respaldo (anteriores) |
|---|---|---|
| Fila de chat | `chat-list-vertical-item tr.chatholder-row-item`, `tr.chatholder-row-item` | `.chat-list-item`, `[class*="chat-item"]`, `[data-testid*="chat-item" i]` |
| Id de la fila | `id` del ancestro `chat-list-vertical-item` | `a[href*="/profile/"]`, `img[src]`, fondo de `.avatar-img` con `<userId>/…`, `data-*id` |
| Nombre / texto | `[data-testid="msgConversationPreview"]`, `.content-preview` | `[class*="name"]`, `[class*="title"]`, `strong`, `b` |
| Avatar | `.avatar-img`, `app-avatar`, `app-chat-avatar-container` | `img`, `[class*="avatar"]` |
| Anuncios | `app-advertising-zone-chat-list-banner`, `app-chat-list-ad`, `app-chat-list-ad-runtime`, `[data-testid="sniffiesChatRow"]`, `[data-testid="ad-signifier"]`, `.ad-list-row-item` | `[class*="advert" i]`, `[class*="sponsor" i]`, `[data-ad-slot]` |
| Diálogos | `[role="dialog"]`, `.modal`, `app-modal` | `[class*="modal" i]` |
| Mapa | `.maplibregl-marker` | instancia capturada por el hook |

Notas:

- `data-testid="sniffiesChatRow"` está en la fila de **anuncio** (`app-chat-list-ad-runtime`), no en un chat.
  Se usa para ocultar anuncios y se excluye de las filas de chat, así que no recibe ★.
- La fila real no muestra el nombre del usuario, solo la vista previa del último mensaje; esa vista
  previa es el nombre del pin y parte del texto sobre el que filtra el filtro de texto.
- El avatar por defecto (`default-avatar-XXXXX.jpg`) no contiene el id completo; por eso el id sale del
  `id` del host `chat-list-vertical-item`.
- En tablas, CSS `order` no aplica: los fijados se mueven en el DOM justo detrás de la cabecera
  "★ Fijados", que se inserta antes de la tabla.
- Las filas de grupos (`[data-testid="groupMessagePreview"]`) se excluyen.

## Cómo saber qué falla

```
snfDiag()
```

Devuelve cuántos nodos matchea cada selector, `rows`, `rowsWithId` y `stars`. Si `rows` es 0 y estás
en la lista de chats, el marcado cambió: añade el nuevo selector al principio de `ROW`.
No borres los existentes.
