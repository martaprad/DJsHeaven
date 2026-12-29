# Avisos de Terceros y Licencias (THIRD_PARTY_NOTICES)

Este documento separa explícitamente la licencia del código fuente de DJsHeaven, las licencias de los archivos de audio, las licencias de las dependencias de software y las condiciones de uso de APIs externas.

> **Importante:** El carácter personal y no comercial de este proyecto **no autoriza** el uso de contenido protegido por derechos de autor sin licencia válida. La licencia del código fuente del repositorio **no se aplica automáticamente** a los archivos de audio de terceros.

---

## 1. Licencia del código fuente (Pendiente de elección por la autora)

Actualmente el repositorio no incluye un archivo `LICENSE` definitivo. A continuación se proponen tres opciones habituales de código abierto para que elijas la que mejor encaje con tus objetivos:

| Licencia | Tipo | Resumen de diferencias |
|---|---|---|
| **MIT** | Permisiva | Muy corta y sencilla. Permite usar, copiar, modificar y redistribuir el código (incluso en proyectos comerciales) siempre que se conserve el aviso de copyright y licencia. |
| **Apache-2.0** | Permisiva con protección de patentes | Similar a MIT en libertad de uso, pero añade concesión explícita de licencias de patentes y exige documentar cambios relevantes en archivos modificados. |
| **GPL-3.0** | Copyleft fuerte | Garantiza que cualquier obra derivada que se distribuya deba mantenerse también bajo licencia libre GPL-3.0 y publicar su código fuente. |

---

## 2. Licencias de los samples de audio

### Samples iniciales de desarrollo (36 archivos WAV generados localmente)
Los 36 samples actualmente declarados en `data/samples.catalog.json` (`source: "internal"`) **no se versionan en Git** y se generan de forma procedimental en local mediante `scripts/import-samples/generate-dev-samples.mjs`.

| Recurso | Autor | Plataforma de origen | Enlace original | Licencia | Enlace a la licencia | Modificaciones |
|---|---|---|---|---|---|---|
| 36 samples WAV de desarrollo (`drums-*`, `bass-*`, `synth-*`, `vocals-*`, `percussion-*`, `keys-*`, `guitar-*`, `brass-*`, `strings-*`, `fx-*`, `live-*`) | DJsHeaven Local Dev Synthesizer (código propio del repositorio) | Generación local (`internal`) | `scripts/import-samples/generate-dev-samples.mjs` | CC0 1.0 Universal | https://creativecommons.org/publicdomain/zero/1.0/ | Ninguna (generados bajo demanda en `local-audio-storage/`). |

### Registro de samples externos de terceros (Plantilla)
Actualmente **no se ha incorporado ningún archivo de audio de terceros** al proyecto. Cuando añadas samples verificados procedentes de Freesound, Freesound Loop Dataset u OpenGameArt, añade una fila por cada archivo en la siguiente tabla antes de publicarlo:

| Nombre | Autor | Plataforma de origen | Enlace original | Licencia | Enlace a la licencia | Modificaciones realizadas |
|---|---|---|---|---|---|---|
| *(Sin archivos externos todavía)* | — | — | — | — | — | — |

---

## 3. Licencias de dependencias de software

Las dependencias instaladas en `frontend/package.json` pertenecen a sus respectivos autores bajo licencias de código abierto:
- **Angular (`@angular/*`):** MIT License — https://github.com/angular/angular/blob/main/LICENSE
- **RxJS (`rxjs`):** Apache-2.0 License — https://github.com/ReactiveX/rxjs/blob/master/LICENSE.txt
- **TypeScript (`typescript`):** Apache-2.0 License — https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt
- **tslib:** 0BSD License — https://github.com/microsoft/tslib/blob/main/LICENSE.txt
- **Jasmine / Karma (dependencias de testing):** MIT License.

---

## 4. Condiciones de uso de APIs externas (Referencia Fase 2)

El MVP actual **no realiza llamadas a APIs externas**. Cuando se integre Freesound en la Fase 2 deberá respetarse estrictamente:
- **Freesound API Terms of Use:** https://freesound.org/docs/api/terms_of_use.html
- **Freesound API Authentication (OAuth2):** https://freesound.org/docs/api/authentication.html
- Cada archivo descargado desde Freesound conserva su licencia individual (CC0, CC-BY, CC-BY-NC, etc.), que deberá verificarse y registrarse antes de incorporarlo.
- **Splice** (https://splice.com/sounds/instruments) se cita únicamente como referencia funcional para la taxonomía de categorías musicales; no se utiliza ningún archivo ni API de Splice.
