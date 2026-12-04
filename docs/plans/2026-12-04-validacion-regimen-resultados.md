# Resultado de la validación A (ejecutada el 2026-12-04)

**Decisión según el criterio fijado de antemano: el régimen NO se usa como filtro, ni en 15m (régimen 1H) ni en 1H (régimen 4H).**

Esto no demuestra que el régimen no sirva: en 1H/4H la diferencia es positiva, pero no se distingue del azar con estos datos.
La validación B (operaciones TSSMC) se descartó el 2026-12-04 por decisión de Warly: no está validado como confirmación y queda solo como contexto.
Motivo: un conteo aproximado de señales (BTC, ETH, TRX, SUI; sin mirar resultados) dio 77 en el periodo reservado, con 1 en contra del régimen 1H y 0 en contra del 4H. La muestra no permite concluir.

## Comprobaciones
- Sin huecos en las velas descargadas.
- Causalidad: el estado calculado solo con el pasado coincide con el del histórico completo (864 cortes en 1H y 4H, 0 discrepancias).
- Una reimplementación independiente en Python reproduce las cifras de 1H/4H.

## Decisiones de programación no escritas en el diseño
Se descartan operaciones con huecos o con régimen atrasado; bootstrap de 10.000 repeticiones con semilla fija.

---

# Validación A: el régimen como filtro

Motor 1.1.0. Exploración dic-2023 a nov-2025; reservado dic-2025 a nov-2026.
R neto = resultado con costes dividido por el riesgo (1,5 ATR).

## Entradas 15m con régimen 1H: NO APRUEBA

- A favor menos en contra (reservado): +0.082 R; IC 95 % [-0.037, +0.198] — mínimo +0,10: no; excluye cero: no
- Por activo: BTC +0.166, ETH +0.157, TRX +0.004, SUI +0.013 — 3 de 4 positivos: sí
- Exploración: -0.001 R — mismo signo positivo: no

| Periodo | Grupo | Operaciones | R neto | R sin costes (info) | Largos R neto | Cortos R neto |
|---|---|---|---|---|---|---|
| reservado | favor | 46077 | -0.370 | +0.057 | -0.443 | -0.306 |
| reservado | contra | 46077 | -0.452 | -0.025 | -0.455 | -0.449 |
| reservado | rango | 144022 | -0.476 | +0.003 | -0.489 | -0.464 |
| reservado | transicion | 43960 | -0.449 | +0.000 | -0.453 | -0.445 |
| exploracion | favor | 94240 | -0.292 | +0.002 | -0.305 | -0.277 |
| exploracion | contra | 94240 | -0.290 | +0.004 | -0.248 | -0.329 |
| exploracion | rango | 279024 | -0.316 | +0.016 | -0.296 | -0.335 |
| exploracion | transicion | 93875 | -0.311 | +0.006 | -0.318 | -0.304 |

## Entradas 1H con régimen 4H: NO APRUEBA

- A favor menos en contra (reservado): +0.125 R; IC 95 % [-0.098, +0.340] — mínimo +0,10: sí; excluye cero: no
- Por activo: BTC +0.152, ETH +0.209, TRX -0.014, SUI +0.192 — 3 de 4 positivos: sí
- Exploración: +0.070 R — mismo signo positivo: sí

| Periodo | Grupo | Operaciones | R neto | R sin costes (info) | Largos R neto | Cortos R neto |
|---|---|---|---|---|---|---|
| reservado | favor | 11617 | -0.116 | +0.086 | -0.180 | -0.064 |
| reservado | contra | 11617 | -0.241 | -0.039 | -0.219 | -0.268 |
| reservado | rango | 34718 | -0.203 | +0.021 | -0.216 | -0.190 |
| reservado | transicion | 11944 | -0.189 | +0.014 | -0.215 | -0.164 |
| exploracion | favor | 25588 | -0.106 | +0.040 | -0.137 | -0.071 |
| exploracion | contra | 25588 | -0.176 | -0.030 | -0.179 | -0.174 |
| exploracion | rango | 65985 | -0.146 | +0.010 | -0.138 | -0.153 |
| exploracion | transicion | 23147 | -0.141 | +0.013 | -0.083 | -0.198 |

## Datos
- BTC 15m: 106800 velas, 2023-11-14 a 2026-11-30T23:45, faltan 0
- BTC 1H: 27600 velas, 2023-10-08 a 2026-11-30T23:00, faltan 0
- ETH 15m: 106800 velas, 2023-11-14 a 2026-11-30T23:45, faltan 0
- ETH 1H: 27600 velas, 2023-10-08 a 2026-11-30T23:00, faltan 0
- TRX 15m: 106800 velas, 2023-11-14 a 2026-11-30T23:45, faltan 0
- TRX 1H: 27600 velas, 2023-10-08 a 2026-11-30T23:00, faltan 0
- SUI 15m: 106800 velas, 2023-11-14 a 2026-11-30T23:45, faltan 0
- SUI 1H: 27600 velas, 2023-10-08 a 2026-11-30T23:00, faltan 0
- BTC 1H: 27600 velas, 2023-10-08 a 2026-11-30T23:00, faltan 0
- BTC 4H: 7800 velas, 2023-05-11 a 2026-11-30T20:00, faltan 0
- ETH 1H: 27600 velas, 2023-10-08 a 2026-11-30T23:00, faltan 0
- ETH 4H: 7800 velas, 2023-05-11 a 2026-11-30T20:00, faltan 0
- TRX 1H: 27600 velas, 2023-10-08 a 2026-11-30T23:00, faltan 0
- TRX 4H: 7800 velas, 2023-05-11 a 2026-11-30T20:00, faltan 0
- SUI 1H: 27600 velas, 2023-10-08 a 2026-11-30T23:00, faltan 0
- SUI 4H: 7800 velas, 2023-05-11 a 2026-11-30T20:00, faltan 0
