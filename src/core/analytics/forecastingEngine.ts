import {
  roundNum,
  type ForecastMethod,
  type ForecastResult,
} from './dataIntelligenceEngine';

function olsLine(values: number[]): { slope: number; intercept: number } {
  const n = values.length;
  const meanX = (n - 1) / 2;
  const meanY = values.reduce((s, v) => s + v, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - meanX;
    sxx += dx * dx;
    sxy += dx * (values[i] - meanY);
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = meanY - slope * meanX;
  return { slope, intercept };
}

function predictOneStep(
  historySlice: number[],
  method: ForecastMethod,
  windowSize: number,
  alpha: number,
  seasonalPeriod: number
): number {
  const n = historySlice.length;
  if (method === 'moving_average') {
    const w = Math.min(windowSize, n);
    const tail = historySlice.slice(n - w);
    return tail.reduce((s, v) => s + v, 0) / tail.length;
  }
  if (method === 'exponential_smoothing') {
    let level = historySlice[0];
    for (let i = 1; i < n; i++) {
      level = alpha * historySlice[i] + (1 - alpha) * level;
    }
    return level;
  }
  if (method === 'linear_trend') {
    const { slope, intercept } = olsLine(historySlice);
    return slope * n + intercept;
  }
  // seasonal_naive
  const idx = n - seasonalPeriod;
  return idx >= 0 ? historySlice[idx] : historySlice[n - 1];
}

export function generateForecast(params: {
  column: string;
  values: number[];
  method: ForecastMethod;
  horizon?: number;
  windowSize?: number;
  alpha?: number;
  seasonalPeriod?: number;
}): ForecastResult {
  const values = params.values.filter((v) => Number.isFinite(v));
  const horizon = Math.max(1, Math.min(24, Math.floor(params.horizon ?? 3)));
  const windowSize = Math.max(2, Math.min(30, Math.floor(params.windowSize ?? 3)));
  const alpha = Math.max(0.05, Math.min(0.95, params.alpha ?? 0.3));
  const seasonalPeriod = Math.max(2, Math.min(24, Math.floor(params.seasonalPeriod ?? 4)));
  const disclaimer =
    'Forecasts are deterministic projections from historical inputs and are NEVER guaranteed outcomes.' as const;

  if (
    values.length < 3 ||
    (params.method === 'seasonal_naive' && values.length < seasonalPeriod * 2)
  ) {
    return {
      column: params.column,
      method: params.method,
      status: 'INSUFFICIENT_DATA',
      trainingWindowSize: values.length,
      horizon,
      historicalValues: values.map((v) => roundNum(v)),
      predictions: [],
      errors: { mae: null, rmse: null, mapePct: null },
      assumptions: ['Insufficient sequential observations to perform walk-forward validation.'],
      limitations: [
        params.method === 'seasonal_naive'
          ? `Seasonal naive requires at least ${seasonalPeriod * 2} observations (received ${values.length}).`
          : `Requires at least 3 historical observations (received ${values.length}).`,
      ],
      guaranteeDisclaimer: disclaimer,
    };
  }

  // Deterministic one-step-ahead walk-forward historical backtesting
  const startIdx =
    params.method === 'seasonal_naive'
      ? seasonalPeriod
      : params.method === 'moving_average'
        ? Math.min(windowSize, values.length - 1)
        : 2;

  let absErrSum = 0;
  let sqErrSum = 0;
  let mapeSum = 0;
  let mapeCount = 0;
  let evalCount = 0;

  for (let i = startIdx; i < values.length; i++) {
    const train = values.slice(0, i);
    const pred = predictOneStep(train, params.method, windowSize, alpha, seasonalPeriod);
    const actual = values[i];
    const err = actual - pred;
    absErrSum += Math.abs(err);
    sqErrSum += err * err;
    if (Math.abs(actual) > 1e-9) {
      mapeSum += (Math.abs(err) / Math.abs(actual)) * 100;
      mapeCount += 1;
    }
    evalCount += 1;
  }

  const mae = evalCount > 0 ? roundNum(absErrSum / evalCount) : null;
  const rmse = evalCount > 0 ? roundNum(Math.sqrt(sqErrSum / evalCount)) : null;
  const mapePct = mapeCount > 0 ? roundNum(mapeSum / mapeCount, 2) : null;

  // Generate horizon predictions
  const predictions: ForecastResult['predictions'] = [];
  const workingSeries = [...values];
  const includeIntervals = values.length >= 6 && rmse !== null && rmse > 0;

  let sesLevel = values[0];
  if (params.method === 'exponential_smoothing') {
    for (let i = 1; i < values.length; i++) {
      sesLevel = alpha * values[i] + (1 - alpha) * sesLevel;
    }
  }
  const linearParams = params.method === 'linear_trend' ? olsLine(values) : null;

  for (let step = 1; step <= horizon; step++) {
    let rawForecast: number;
    if (params.method === 'linear_trend' && linearParams) {
      rawForecast = linearParams.slope * (values.length + step - 1) + linearParams.intercept;
    } else if (params.method === 'exponential_smoothing') {
      rawForecast = sesLevel;
    } else if (params.method === 'seasonal_naive') {
      const idx = values.length - seasonalPeriod + ((step - 1) % seasonalPeriod);
      rawForecast = values[idx];
    } else {
      const w = Math.min(windowSize, workingSeries.length);
      const tail = workingSeries.slice(workingSeries.length - w);
      rawForecast = tail.reduce((s, v) => s + v, 0) / tail.length;
      workingSeries.push(rawForecast);
    }

    const pt = roundNum(rawForecast);
    const margin = includeIntervals ? roundNum(1.96 * rmse! * Math.sqrt(step)) : undefined;
    predictions.push({
      step,
      pointForecast: pt,
      ...(margin !== undefined ? { lower95: roundNum(pt - margin), upper95: roundNum(pt + margin) } : {}),
    });
  }

  return {
    column: params.column,
    method: params.method,
    status: 'OK',
    trainingWindowSize: values.length,
    horizon,
    historicalValues: values.map((v) => roundNum(v)),
    predictions,
    errors: { mae, rmse, mapePct },
    assumptions: [
      `Method "${params.method}" trained on ${values.length} sequential observations.`,
      params.method === 'exponential_smoothing'
        ? `Simple exponential smoothing uses alpha=${alpha}.`
        : params.method === 'moving_average'
          ? `Trailing moving average uses window w=${Math.min(windowSize, values.length)}.`
          : params.method === 'seasonal_naive'
            ? `Seasonal period set to ${seasonalPeriod}.`
            : 'Linear trend projects constant OLS slope across equal intervals.',
    ],
    limitations: [
      includeIntervals
        ? 'Residual bands (±1.96 * RMSE * sqrt(step)) assume stationary forecast errors.'
        : 'Uncertainty intervals omitted due to short series or zero historical residual error.',
      'Does not model exogenous regime shifts or unobserved confounders.',
    ],
    guaranteeDisclaimer: disclaimer,
  };
}
