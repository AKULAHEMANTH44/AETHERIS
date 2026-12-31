# Phase 36 — Trend, Anomaly & Walk-Forward Forecasting Validation

## Trend & Periodicity (`trendAnalysisEngine.ts`)
- Requires at least 3 sequential numeric observations (`INSUFFICIENT_DATA` otherwise).
- Computes OLS step slope, bounded trailing moving averages, step-delta change-point indices exceeding `meanAbsDelta + 1.8 * stdDelta`, and lag autocorrelation cycles ($r_k \ge 0.55$ when $n \ge 6$).

## Anomaly Detection (`anomalyDetectionEngine.ts`)
- Uses sample Z-score ($|z| \ge zThreshold$, default `2.5`), Tukey IQR fences ($[Q1 - 1.5\cdot\text{IQR}, Q3 + 1.5\cdot\text{IQR}]$), and optional `minAllowed` / `maxAllowed` thresholds.
- Distinguishes:
  - `statistical_outlier`: Extreme deviation by Z-score/IQR.
  - `threshold_alert`: Domain bound exceeded without statistical extremity.
  - `potential_data_error`: Magnitude $|z| \ge 4$ or unexpected negative value inside a predominantly non-negative series.

## Deterministic Forecasting (`forecastingEngine.ts`)
Supported bounded methods (horizon `1..24`):
1. `moving_average` (recursive trailing window `2..30`)
2. `exponential_smoothing` (SES level update, $\alpha \in [0.05, 0.95]$)
3. `linear_trend` (OLS projection over sequential step index)
4. `seasonal_naive` (period repetition requiring $n \ge 2 \cdot \text{period}$)

### Walk-Forward Historical Backtesting
Before emitting future steps, `generateForecast` evaluates one-step-ahead out-of-sample predictions across the historical tail and computes `MAE`, `RMSE`, and `MAPE%`. Residual 95% intervals ($\pm 1.96 \cdot \text{RMSE}\cdot\sqrt{h}$) are attached only when `n >= 6` and `RMSE > 0`. Every forecast carries `guaranteeDisclaimer: 'Forecasts are deterministic projections from historical inputs and are NEVER guaranteed outcomes.'`.
