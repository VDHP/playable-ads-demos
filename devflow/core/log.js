'use strict';

// Logs always go to stderr so that `--json` can own stdout (§11.2).
function makeLog ({ stream = process.stderr, verbose = false, stage = null } = {}) {
    const prefix = stage ? `[${stage}] ` : '';
    const write = (line) => { stream.write(`${prefix}${line}\n`); };
    return {
        info: (m) => write(m),
        step: (m) => write(`• ${m}`),
        warn: (m) => write(`warn: ${m}`),
        error: (m) => write(`error: ${m}`),
        verbose: (m) => { if (verbose) { write(`· ${m}`); } },
        child: (name) => makeLog({ stream, verbose, stage: name })
    };
}

module.exports = { makeLog };
