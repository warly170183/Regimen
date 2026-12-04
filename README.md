# RÉGIMEN

Clasifica el mercado de perpetuos USDT de OKX en alcista, bajista, rango o transición.

## Uso decidido (2026-12-04)

**Solo orientación de tendencia de mercado.** No es filtro de entradas ni confirmación validada.

- Describe el estado actual con velas cerradas; no predice y reconoce los giros con retraso.
- La confluencia (0-100) no es una probabilidad.
- La invalidación indica cuándo deja de valer la lectura del régimen; no es un stop.
- Las señales para Titan (`data/titan-senales.jsonl`) van marcadas como no calibradas.

Motivo: la [validación A](docs/plans/2026-12-04-validacion-regimen-resultados.md) no aprobó y la B se descartó por muestra insuficiente.

## Arranque

Requiere Node 22.12 o superior.

```
npm install
npm start
```

Abre http://localhost:3000

## Comandos

- `npm run lint`: comprobación de tipos.
- `npx vitest run`: pruebas.
- `npm run validar`: repite la validación A (descarga datos de OKX).
