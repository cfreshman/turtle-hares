module.exports = function progress(previous, line) {
  const state = previous || { phase: null, step: 0, total: 0, percent: 0 };
  const text = typeof line === 'string' ? line.trim() : '';

  // Ignore empty or non-string lines
  if (!text) return state;

  // Parse stage encode line
  const encodeMatch = text.match(/^stage encode\s*\(([^)]+)\)$/);
  if (encodeMatch) {
    const params = encodeMatch[1];
    const stepsMatch = params.match(/steps=(\d+)/);
    const total = stepsMatch ? parseInt(stepsMatch[1], 10) : 0;
    return {
      phase: 'encode',
      step: 0,
      total: total,
      percent: 0
    };
  }

  // Parse stage denoise line
  if (text === 'stage denoise') {
    return {
      phase: 'denoise',
      step: state.step,
      total: state.total,
      percent: state.percent
    };
  }

  // Parse step line: step X/Y (time)
  const stepMatch = text.match(/^step\s+(\d+)\/(\d+)\s*\([^)]+\)$/);
  if (stepMatch) {
    const step = parseInt(stepMatch[1], 10);
    const total = parseInt(stepMatch[2], 10);

    // Ignore invalid steps (step > total or step < 0)
    if (step > total || step < 0) {
      return state;
    }

    // Ignore late steps (step <= current step)
    if (step <= state.step) {
      return state;
    }

    // Calculate percentage: (step / total) * 100, rounded to nearest integer
    const percent = Math.round((step / total) * 100);

    return {
      phase: 'denoise',
      step: step,
      total: total,
      percent: percent
    };
  }

  // Parse stage decode line
  if (text === 'stage decode') {
    return {
      phase: 'decode',
      step: state.total,
      total: state.total,
      percent: 100
    };
  }

  // Ignore any other lines
  return state;
};
