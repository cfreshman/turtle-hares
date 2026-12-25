function check(toPCM) {
  const rate = 44100;
  const input = new Float32Array(44100);
  for (let i = 0; i < 44100; i++) {
    input[i] = Math.sin(2 * Math.PI * 440 * i / rate) * 0.5;
  }
  input[44099] = 0.99;

  const slices = [];
  for (let i = 0; i < input.length; i += 1024) {
    slices.push(input.slice(i, Math.min(i + 1024, input.length)));
  }

  const a = new Int16Array(toPCM([input], rate));
  const b = new Int16Array(toPCM(slices, rate));

  if (a.length !== 16000 || b.length !== 16000) {
    throw new Error('Expected length 16000, got ' + a.length + ' and ' + b.length);
  }

  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      throw new Error('Mismatch at index ' + i + ': ' + a[i] + ' vs ' + b[i]);
    }
  }
}

module.exports = check;
