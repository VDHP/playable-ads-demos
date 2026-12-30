// devflow/test/fixtures/printer.js — prints 50 numbered lines then exits with the code given in argv[2]
'use strict';
for (let i = 1; i <= 50; i++) { console.log(`line ${i}`); }
process.exit(Number(process.argv[2] || 0));
