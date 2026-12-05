# RÉGIMEN

Clasifica el mercado de perpetuos USDT de OKX en alcista, bajista, rango o transición.

## Uso decidido (2026-12-04)

**Solo orientación de tendencia de mercado.** No es filtro de entradas ni confirmación validada.

- Describe el estado actual con velas cerradas; no predice y reconoce los giros con retraso.
- La confluencia (0-100) no es una probabilidad.
- La invalidación indica cuándo deja de valer la lectura del régimen; no es un stop.
- Las señales para Titan (`data/titan-senales.jsonl`) van marcadas como no calibradas.

Motivo: la [validación A](docs/plans/2026-12-04-validacion-regimen-resultados.md) no aprobó y la B se descartó por muestra insuficiente.

## App portable (Windows)

RÉGIMEN es un módulo del ecosistema **Titán** y se distribuye como app de escritorio portable
(Electron), sin instalación ni Node.js:

```
npm install
node node_modules/electron/install.js   # solo la primera vez (npm 11 no ejecuta scripts de instalación)
npm run desktop
```

Genera en `release/`:

- `Regimen-<versión>-win-x64/Regimen.exe` (carpeta autocontenida, arranque rápido) y su `.zip`.
- `Regimen-<versión>-portable.exe` (un solo archivo).

Todos los datos (registro encadenado, radar, alertas y preferencias, señales para Titán) se
guardan en la carpeta `datos/` junto al `.exe`. Para llevar la app a otro PC basta con copiar la
carpeta completa, `datos/` incluida. Necesita internet para leer OKX.

Integración con Titán: ver [TITAN_INTEGRATION.md](TITAN_INTEGRATION.md).

## Desarrollo

Requiere Node 22.12 o superior.

```
npm install
npm run dev      # servidor con Vite en http://localhost:3000 (datos en ./data)
npm start        # compila y sirve la versión de producción
```

## Comandos

- `npm run lint`: comprobación de tipos.
- `npm test`: pruebas.
- `npm run validar`: repite la validación A (descarga datos de OKX).
- `npm run desktop`: genera la app portable.
- `npm run desktop:dev`: abre la app de escritorio sin empaquetar.
- `npm run release:publish`: publica en GitHub la Release `v<versión>` con el `.zip` y el `.exe` de `release/` (antes: `git tag` y `git push origin v<versión>`).

Nota: si se lanza el `.exe` desde la terminal de VS Code, quitar antes la variable
`ELECTRON_RUN_AS_NODE`, o Electron se cierra sin abrir ventana.
