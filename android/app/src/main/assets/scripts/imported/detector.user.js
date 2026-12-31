// ==UserScript==
// @name         Detector de Mídia Sniff
// @namespace    https://viayoo.com/
// @version      0.2-snf
// @description  Sniff Media Resource integrado al panel del logo (sin botón flotante).
// @author       Eterna e José
// @run-at       document-end
// @match        https://*/*
// @grant        none
// @license      MIT License
// ==/UserScript==

(function () {
    'use strict';

    // === Overlay Player
    let overlay;
    function openPlayer(src, type) {
        if (overlay) overlay.remove();

        overlay = document.createElement("div");
        Object.assign(overlay.style, {
            position: "fixed",
            inset: "0",
            background: "rgba(0,0,0,0.9)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 2147483620
        });

        const box = document.createElement("div");
        Object.assign(box.style, {
            width: "min(92vw, 340px)",
            background: "#0f1e35",
            border: "1px solid rgba(230,201,138,0.35)",
            borderRadius: "12px",
            padding: "12px",
            position: "relative",
            boxShadow: "0 0 30px rgba(0,0,0,0.55)"
        });

        const media = document.createElement(type);
        media.src = src;
        media.controls = true;
        media.autoplay = true;
        media.style.width = "100%";

        const close = document.createElement("button");
        close.type = "button";
        close.innerText = "✖";
        Object.assign(close.style, {
            position: "absolute",
            top: "8px",
            right: "10px",
            cursor: "pointer",
            color: "#e6c98a",
            background: "rgba(7,16,30,0.75)",
            border: "1px solid rgba(255,255,255,0.18)",
            borderRadius: "8px",
            padding: "2px 8px",
            fontSize: "16px"
        });
        close.onclick = () => {
            overlay.remove();
            if (window.SNF && SNF.unregisterSheet) SNF.unregisterSheet('detector-player');
        };

        box.appendChild(media);
        box.appendChild(close);
        overlay.appendChild(box);
        document.body.appendChild(overlay);
        if (window.SNF && SNF.registerSheet) SNF.registerSheet('detector-player', () => { if (overlay) overlay.remove(); });
    }

    // === Função que varre toda a página
    function sniffMedia() {
        const mediaList = [];

        document.querySelectorAll('video, audio').forEach(el => {
            if (el.src) mediaList.push({ src: el.src, type: el.tagName.toLowerCase() });
            el.querySelectorAll('source').forEach(s => {
                if (s.src) mediaList.push({ src: s.src, type: el.tagName.toLowerCase() });
            });
        });

        document.querySelectorAll('a[href$=".mp4"], a[href$=".mp3"], a[href$=".m4a"], a[href$=".webm"], a[href$=".ogg"], a[href$=".m3u8"]').forEach(a => {
            mediaList.push({ src: a.href, type: "video" });
        });

        if (mediaList.length === 0) {
            if (window.SNF && SNF.toast) SNF.toast("No se encontraron medios en esta página");
            else alert("No se encontraron medios en esta página");
            return;
        }

        openPlayer(mediaList[0].src, mediaList[0].type);
        console.log("👁️ Mídias detectadas:", mediaList.map(m => m.src));
    }

    window.__SNF_DETECT_MEDIA__ = sniffMedia;
    if (window.SNF && SNF.addPanelItem) {
        SNF.addPanelItem('Detectar medios', function () {
            if (SNF.openPanel) SNF.openPanel(false);
            sniffMedia();
        }, { id: 'detector', top: true });
    }
})();
