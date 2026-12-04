# Validación A: el régimen como filtro (fijado antes de ver resultados)

## Intención
Titán usará el régimen como filtro y confirmación, nunca para abrir operaciones.
A mide si separa condiciones buenas y malas con entradas neutras. B (después) lo medirá
sobre las operaciones Triple Screen + SMC de NautiLab; sin B no se valida como confirmación.

## Opciones consideradas
A entradas neutras (elegida, primero), B entradas TSSMC (después), C operaciones reales (descartada por muestra).

## Datos
- BTC, ETH, TRX, SUI; perpetuos USDT de OKX; solo velas cerradas.
- Exploración: 2023-12-01 a 2025-12-01 (UTC). Reservado: 2025-12-01 a 2026-12-01, se evalúa una vez.

## Reglas
- Entradas 15m con régimen 1H, y 1H con régimen 4H. Solo velas del régimen ya cerradas.
- En cada vela, un largo y un corto a la apertura siguiente.
- Stop 1,5 ATR(14), objetivo 3 ATR, máximo 24 velas. Si una vela toca ambos, cuenta el stop.
- Grupos: a favor, en contra, rango, transición.

## Costes (aunque Quantfury no cobra comisiones, decisión de Warly)
Comisión 0,055 % y deslizamiento 0,02 % por lado; funding 0,01 % cada 8 h siempre en contra.
El resultado sin costes se muestra solo como información.

## Criterio de aprobado, por temporalidad, en el periodo reservado
1. R neto medio a favor menos en contra >= 0,10.
2. Intervalo del 95 % (bootstrap de semanas enteras) que excluye el cero.
3. Mismo signo (positivo) en al menos 3 de 4 activos y en exploración.

Si no cumple, no se usa como filtro. No se ajustan cifras tras ver resultados.

## Decisiones de implementación (de Claude)
- Si la apertura salta el stop, se sale a la apertura; el objetivo se llena en su nivel.
- Salida por tiempo al cierre de la vela 24.
- Las operaciones de exploración que terminan dentro del periodo reservado se descartan.
- Desglose por largo y corto como información, para detectar que el resultado sea solo la deriva del mercado.
- Comando `npm run validar`; no cambia la interfaz ni el motor.
