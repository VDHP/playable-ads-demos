// devflow/test/fixtures/sleeper.js — never ends on its own (used to test timeouts)
'use strict';
console.log('sleeping');
setInterval(() => {}, 1000);
