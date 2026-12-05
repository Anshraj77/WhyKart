const RAMP_STAGES = [[60, 50], [120, 250], [120, 500], [300, 500], [60, 0]];
const SPIKE_STAGES = [[30, 50], [5, 500], [30, 500], [5, 50], [60, 50], [15, 0]];

const stageOptions = (stages) => stages.map(([seconds, target]) => ({ duration: `${seconds}s`, target }));

const SCENARIOS = {
  smoke: { executor: 'per-vu-iterations', vus: 1, iterations: 5, maxDuration: '1m' },
  ramp: { executor: 'ramping-vus', startVUs: 10, stages: stageOptions(RAMP_STAGES) },
  spike: { executor: 'ramping-vus', startVUs: 10, stages: stageOptions(SPIKE_STAGES) },
  soak: { executor: 'constant-vus', vus: 100, duration: '30m' },
};

export function phaseAt(profile, elapsedMs) {
  if (profile === 'ramp') {
    const start = RAMP_STAGES.slice(0, 3).reduce((seconds, stage) => seconds + stage[0], 0);
    const end = start + RAMP_STAGES[3][0];
    if (elapsedMs < start * 1000) return 'ramp_up';
    return elapsedMs < end * 1000 ? 'steady_500' : 'ramp_down';
  }
  if (profile === 'spike') {
    if (elapsedMs < 30000) return 'warmup';
    return elapsedMs < 70000 ? 'burst' : 'recovery';
  }
  return profile;
}

export function optionsFor(profile) {
  if (!Object.prototype.hasOwnProperty.call(SCENARIOS, profile)) {
    throw new Error('PROFILE must be one of smoke, ramp, spike, or soak');
  }

  const phase = profile === 'ramp' ? ',phase:steady_500' : '';
  const thresholds = {
    http_req_failed: [profile === 'smoke' ? 'rate==0' : 'rate<0.01'],
    checks: [profile === 'smoke' ? 'rate==1' : 'rate>0.99'],
    [`http_reqs{endpoint:feed${phase}}`]: ['count>0'],
    [`http_req_duration{endpoint:feed${phase}}`]: ['p(95)<300'],
    [`http_reqs{endpoint:events${phase}}`]: ['count>0'],
  };
  if (profile === 'ramp') thresholds['http_req_failed{phase:steady_500}'] = ['rate<0.01'];

  return {
    scenarios: { [profile]: { ...SCENARIOS[profile], gracefulStop: '15s' } },
    thresholds,
    discardResponseBodies: true,
    noCookiesReset: true,
    maxRedirects: 0,
    systemTags: ['status', 'method', 'name', 'scenario', 'expected_response', 'check', 'error_code'],
    summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  };
}

export function journeyFor(profile, vu, iteration) {
  const smokeSlots = [0, 20, 28, 50, 90];
  const slot = profile === 'smoke' ? smokeSlots[iteration % smokeSlots.length] : (vu * 17 + iteration * 37) % 100;
  return {
    paginate: slot < 25,
    search: slot < 20,
    detail: slot < 65,
    cart: slot >= 20 && slot < 30,
    purchase: slot >= 20 && slot < 23,
    skip: slot >= 85 && slot < 95,
    dwellSeconds: 1 + (vu + iteration) % 4,
    pauseSeconds: 1 + ((vu * 7 + iteration) % 5) / 2,
  };
}
