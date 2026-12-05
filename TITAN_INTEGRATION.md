# Integración RÉGIMEN ↔ Titán

RÉGIMEN es un módulo adyacente del ecosistema **Titán**. Se comunica solo dentro del mismo PC
(loopback) con el protocolo `titan-bridge-v1`. Sin nube, sin claves y sin órdenes reales.

## 1. Cómo encuentra Titán a RÉGIMEN

| Modo | Dirección |
|---|---|
| App de escritorio (`Regimen.exe`) | `http://127.0.0.1:4320` (si está ocupado, prueba 4321, 4322…) |
| Desarrollo (`npm run dev`) | `http://127.0.0.1:3000` |

Mientras RÉGIMEN está abierto, la dirección real queda en `data/runtime.json`
(app de escritorio: `datos/data/runtime.json`, junto al `.exe`); se borra al cerrar:

```json
{ "appId": "regimen", "protocol": "titan-bridge-v1", "version": "1.2.0", "engineVersion": "1.1.0",
  "url": "http://127.0.0.1:4320", "port": 4320, "pid": 1234,
  "health": "http://127.0.0.1:4320/api/health",
  "signals": "http://127.0.0.1:4320/api/titan/senales" }
```

Si RÉGIMEN se cerró a la fuerza, `runtime.json` puede quedar desactualizado: confirmar siempre con
`/api/health` antes de usar la dirección.

## 2. Rutas

| Método y ruta | Uso |
|---|---|
| `GET /api/health` | `{ ok, appId, version, engineVersion, protocol }` |
| `GET /api/titan/senales` | Última señal por activo (BTC, ETH, TRX, SUI) y temporalidad (15m, 1H, 4H, 1Dutc) |

Las señales se calculan en el servidor con velas **cerradas** de OKX y también se añaden a
`data/titan-senales.jsonl` (una por vela). Campos principales: `activo`, `temporalidad`, `openTs`,
`regimen` (`alcista` / `bajista` / `rango` / `transicion`), `direccion`, `confianza` (0-100),
`invalidacion` (inferior/superior), `hmm`, `version`.

## 3. Cómo debe usarlas Titán

- **Solo orientación de tendencia.** La validación A no aprobó el régimen como filtro de entradas
  (ver README): no usarlo como confirmación ni como disparador.
- `calibrada: false`: la confianza no es una probabilidad.
- La invalidación indica cuándo deja de valer la lectura del régimen; no es un stop.
- El servidor solo atiende peticiones con `Host`/`Origin` locales (`localhost`, `127.0.0.1`).
