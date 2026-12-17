// Wrapper for /harness-audit command -> delegates to auto-improve.js
const { execFileSync } = require('child_process');
const path = require('path');
execFileSync(process.execPath, [path.join(__dirname, 'auto-improve.js')], { stdio: 'inherit' });
