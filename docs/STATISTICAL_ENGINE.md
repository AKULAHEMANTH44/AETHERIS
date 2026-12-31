# Phase 36 — Statistical, Correlation & Regression Engine

## Descriptive Statistics (`statisticalEngine.ts`)
- **Mean**: Arithmetic mean $\bar{x} = \frac{1}{n}\sum x_i$. Missing or non-numeric cells are excluded and reported explicitly (`missingCount`, `invalidCount`) rather than coerced to `0`.
- **Median & Percentiles (`p10`, `p25/q1`, `p50`, `p75/q3`, `p90`)**: Computed via linear interpolation at sorted index $p \cdot (n - 1)$, yielding `iqr = q3 - q1`.
- **Mode**: All values tied for maximum frequency when count > 1 (or single observation when `n = 1`).
- **Variance & Standard Deviation**: Reports both population variance ($\frac{1}{n}\sum(x_i - \bar{x})^2$) and Bessel-corrected sample variance ($\frac{1}{n-1}\sum(x_i - \bar{x})^2$ when $n \ge 2$).
- **Weighted Average**: $\frac{\sum x_i w_i}{\sum w_i}$ across aligned non-negative numeric weights; returns `null` if total weight $\le 0$.
- **Insufficient Data Guard**: Non-numeric or empty numeric columns return `status: 'INSUFFICIENT_DATA'` with `null` numeric aggregations and categorical `frequencyTop` counts.

## Correlation Engine (`correlationEngine.ts`)
- **Sample Covariance**: $\frac{1}{n-1}\sum(x_i - \bar{x})(y_i - \bar{y})$.
- **Pearson $r$**: Clamped to $[-1, 1]$; returns `null` and `'insufficient'` when variance on either axis is zero.
- **Spearman $\rho$**: Assigns average 1-based ranks for tied values and computes Pearson $r$ on ranks.
- **Causal Safety**: Every correlation result includes `causationWarning: 'Correlation does not establish causation.'`.

## Ordinary Least Squares Regression (`computeLinearRegression`)
- Computes $\text{slope} = S_{xy}/S_{xx}$, $\text{intercept} = \bar{y} - \text{slope}\cdot\bar{x}$, coefficient of determination $R^2$, MAE, and RMSE.
- Guards zero predictor variance ($S_{xx} = 0$) and `< 2` aligned pairs by returning `status: 'INSUFFICIENT_DATA'`.
